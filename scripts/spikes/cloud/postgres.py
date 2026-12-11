"""Run with Python 3.9+ and Docker. No host port or existing database."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
import subprocess
import time


def docker(*args, **options):
    return subprocess.run(["docker", *args], check=True, text=True,
                          capture_output=True, timeout=35, **options).stdout.strip()


@contextmanager
def database():
    image = "public.ecr.aws/supabase/postgres:17.6.1.166"
    start = """set -eu
    initdb -D /tmp/probe -A trust >/dev/null
    exec postgres -D /tmp/probe -k /tmp -c listen_addresses='' -c shared_preload_libraries=pg_cron \
        -c cron.database_name=postgres -c cron.use_background_workers=on"""
    container = docker("run", "-d", "--network", "none", "--rm", "--tmpfs", "/tmp",
                       "--user", "postgres", "--entrypoint", "sh", image, "-c", start)
    try:
        psql = ["exec", "-i", container, "psql", "-h", "/tmp", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres"]
        for _ in range(100):
            if subprocess.run(["docker", "exec", container, "pg_isready", "-h", "/tmp"],
                              capture_output=True).returncode == 0:
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("isolated Postgres did not become ready")
        yield psql
    finally:
        docker("rm", "-f", container)


def run(psql):
    def sql(statement):
        return docker(*psql, input=statement)

    def check(statement, expected):
        result = sql(statement)
        assert result == expected, (statement, result, expected)

    @contextmanager
    def transaction(statement):
        with subprocess.Popen(["docker", *psql], text=True, stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE) as session:
            try:
                session.stdin.write("BEGIN;\n" + statement + "\nSELECT 'ready';\n")
                session.stdin.flush()
                assert session.stdout.readline().strip() == "ready"
                yield session
            finally:
                session.stdin.close()

    def await_lock(name):
        for _ in range(60):
            if sql(f"SELECT count(*) FROM pg_stat_activity WHERE application_name='{name}' AND wait_event_type='Lock'") == "1":
                return
            time.sleep(0.025)
        raise RuntimeError("second client failed to contend")

    sql(Path(__file__).with_name("arbitrate.sql").read_text())
    print("Postgres", sql("SHOW server_version"))
    sql("INSERT INTO offer(id,deadline) SELECT i,clock_timestamp()+interval '10 minutes' FROM generate_series(1,7) i")
    check("SELECT command(1,'save','save','wait',0)", "v1")
    check("SELECT command(1,'invalid','final','unoffered',0)", "illegal")
    check("SELECT command(1,'replace','save','move',1)", "v2")
    check("SELECT command(1,'save','save','wait',0)", "v1")
    check("SELECT command(1,'save','save','move',0)", "key-reused")
    check("SELECT command(1,'old','clear',NULL,1)", "stale")
    check("SELECT command(1,'clear','clear',NULL,2)", "v3")
    check("SELECT command(1,'timer','expiry',NULL,0)", "early")
    sql("UPDATE offer SET deadline=clock_timestamp() WHERE id=1")
    check("SELECT command(1,'timer','expiry',NULL,0)", "expired-wait")

    with ThreadPoolExecutor(max_workers=4) as pool:
        def batch(*statements):
            return list(pool.map(sql, statements))

        # Both expected version 0. Exactly one default becomes durable.
        results = batch("SELECT command(2,'a','save','wait',0)", "SELECT command(2,'b','save','move',0)")
        assert sorted(results) == ["stale", "v1"]
        # Duplicate final deliveries racing a replacement. Either serial order can win.
        final = "SELECT command(2,'final','final','wait',0)"
        outcomes = batch(final, final, "SELECT command(2,'replace','save','move',1)")
        assert outcomes[:2] == ["final-wait"] * 2 and outcomes[2] in ("v2", "closed")
        check("SELECT count(*) FROM advance WHERE decision=2", "1")

        # Establish order using observed lock waits. The holder changes the deadline to
        # a past instant on commit to simulate crossing it while the contenders wait.
        with transaction("UPDATE offer SET saved='move', deadline=clock_timestamp() WHERE id=3;") as held:
            requests = []
            for name, expr in [("latefinal", "'f','final','wait',0"), ("latesave", "'s','save','wait',0"),
                               ("due", "'x','expiry',NULL,0")]:
                requests.append(pool.submit(sql, f"SET application_name='{name}'; SELECT command(3,{expr})"))
                await_lock(name)
            held.stdin.write("COMMIT;\n")
            held.stdin.flush()
        results = [r.result() for r in requests]
        assert all(r in ("closed", "late") for r in results[:2])
        assert results[2] == "expired-move"
        check("SELECT command(3,'x','expiry',NULL,0)", "expired-move")

        # Conditional update with a real wall-clock cutoff behind a pure row lock.
        with transaction("DO $$ BEGIN PERFORM id FROM offer WHERE id=4 FOR UPDATE; END $$;") as held:
            cutoff = sql("SELECT clock_timestamp()+interval '1.5 seconds'")
            future = pool.submit(sql, f"SET application_name='cas'; UPDATE offer SET saved='move' WHERE id=4 AND clock_timestamp()<'{cutoff}'::timestamptz RETURNING id")
            await_lock("cas")
            sql(f"SELECT pg_sleep(greatest(0,extract(epoch FROM '{cutoff}'::timestamptz-clock_timestamp())))")
            held.stdin.write("COMMIT;\n")
            held.stdin.flush()
        check(f"SELECT clock_timestamp()>'{cutoff}'::timestamptz", "t")
        cas = future.result()
        assert cas == "4", ("conditional update behavior changed", cas)
        print("conditional update across unchanged row lock returned", repr(cas))

    # Kill the DB session between transition and commit. A fresh client sweeps the overdue row.
    sql("UPDATE offer SET deadline=clock_timestamp() WHERE id=5")
    with transaction("SET application_name='crash'; DO $$ BEGIN PERFORM command(5,'job','expiry',NULL,0); END $$;"):
        check("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='crash'", "t")
    check("SELECT count(*) FROM advance WHERE decision=5", "0")
    sweep = """WITH due AS (SELECT id FROM offer WHERE deadline<=clock_timestamp() AND resolved IS NULL
      ORDER BY deadline LIMIT 10 FOR UPDATE SKIP LOCKED)
      SELECT command(id,'job','expiry',NULL,0) FROM due"""
    check(sweep, "expired-wait")
    check(sweep, "")
    check("SELECT command(5,'job','expiry',NULL,0)", "expired-wait")

    # One sweep poll per 100 ms plus local Docker/psql overhead. Simulate lost delayed jobs.
    sql("INSERT INTO offer(id,deadline) SELECT 100+i,clock_timestamp()+i*interval '75 ms' FROM generate_series(1,20) i")
    until = time.monotonic() + 12
    while sql("SELECT count(*) FROM offer WHERE id>100 AND resolved IS NULL") != "0":
        assert time.monotonic() < until
        sql(sweep)
        time.sleep(0.1)
    print("20 expiry latenesses in ms, p50/p95/max:", sql("""
        SELECT round(percentile_disc(0.5) WITHIN GROUP (ORDER BY ms)),round(percentile_disc(0.95)
        WITHIN GROUP (ORDER BY ms)),round(max(ms)) FROM (SELECT extract(epoch FROM resolved_at-deadline)*1000 ms
        FROM offer WHERE id>100) timings"""))
    check("SELECT count(*) FROM advance", "24")
    print("PASS ordered defaults, competing finals and expiry, rollback, replay and recovery")

    sql("CREATE EXTENSION pgmq; CREATE EXTENSION pg_cron; SELECT pgmq.create('expiry')")
    print("extensions:", sql("SELECT extname,extversion FROM pg_extension WHERE extname IN ('pgmq','pg_cron') ORDER BY 1"))
    sql("""BEGIN;
      INSERT INTO offer(id,deadline) VALUES (500,clock_timestamp()+interval '1 second');
      SELECT pgmq.send('expiry','{"decision":500}',1);
      COMMIT;""")
    read = "SELECT msg_id,read_ct FROM pgmq.read('expiry',2,1)"
    check(read, "")
    time.sleep(1.05)
    first = sql(read)
    assert first.endswith("|1"), first
    msg = int(first.split("|")[0])
    # First worker committed its read, then disappeared before writing or acknowledging.
    check(read, "")
    time.sleep(2.05)
    check(read, f"{msg}|2")
    check("SELECT command(500,'job','expiry',NULL,0)", "expired-wait")
    check(f"SELECT pgmq.delete('expiry',{msg})", "t")
    check("SELECT command(500,'job','expiry',NULL,0)", "expired-wait")

    # Independent pg_cron backend: no inline call from the test for these ten missed wakes.
    sql("INSERT INTO offer(id,deadline) SELECT 1000+i,clock_timestamp()+i*interval '200 ms' FROM generate_series(1,10) i")
    job = int(sql("SELECT cron.schedule('lost-wakes','1 second',$sweep$" + sweep + "$sweep$)"))
    until = time.monotonic() + 12
    while sql("SELECT count(*) FROM offer WHERE id>1000 AND resolved IS NULL") != "0":
        assert time.monotonic() < until, "scheduled sweep failed"
        time.sleep(0.15)
    sql(f"SELECT cron.unschedule({job})")
    print("10 cron recovery latenesses in ms, min/max:", sql("""SELECT round(min(extract(epoch FROM resolved_at-deadline)*1000)),
        round(max(extract(epoch FROM resolved_at-deadline)*1000)) FROM offer WHERE id>1000"""))
    check("SELECT count(*) FROM advance", "35")
    print("PASS delayed visibility, lease redelivery and independent one-second cron sweep")


if __name__ == "__main__":
    with database() as clients:
        run(clients)
