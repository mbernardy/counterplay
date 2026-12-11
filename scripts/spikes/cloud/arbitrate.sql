-- Disposable one-offer combat fixture. Caller already decoded and authorized the command.
CREATE TABLE offer (
  id integer PRIMARY KEY,
  deadline timestamptz NOT NULL,
  version integer NOT NULL DEFAULT 0,
  saved text,
  resolved text,
  resolved_at timestamptz
);
CREATE INDEX due_offers ON offer(deadline) WHERE resolved IS NULL;
CREATE TABLE receipt (
  decision integer REFERENCES offer,
  operation text,
  body jsonb NOT NULL,
  outcome text NOT NULL,
  PRIMARY KEY (decision, operation)
);
CREATE TABLE advance (decision integer PRIMARY KEY REFERENCES offer, choice text NOT NULL);

CREATE FUNCTION command(d integer, op text, verb text, choice text, expected integer)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  current_offer offer;
  previous receipt;
  body_key jsonb := jsonb_build_array(verb, choice, expected);
  arb_time timestamptz;
  outcome text;
  selected text;
BEGIN
  SELECT * INTO STRICT current_offer FROM offer WHERE id = d FOR UPDATE;
  arb_time := clock_timestamp();
  SELECT * INTO previous FROM receipt WHERE decision = d AND operation = op;
  IF FOUND THEN
    IF previous.body <> body_key THEN RETURN 'key-reused'; END IF;
    RETURN previous.outcome;
  END IF;
  IF current_offer.resolved IS NOT NULL THEN RETURN 'closed'; END IF;
  IF verb = 'expiry' THEN
    IF arb_time < current_offer.deadline THEN RETURN 'early'; END IF;
    selected := coalesce(current_offer.saved, 'wait');
    outcome := 'expired-' || selected;
  ELSIF arb_time >= current_offer.deadline THEN RETURN 'late';
  ELSIF verb IN ('save','clear') AND expected IS DISTINCT FROM current_offer.version THEN RETURN 'stale';
  ELSIF verb IN ('save','final') AND (choice IS NULL OR choice NOT IN ('wait','move')) THEN RETURN 'illegal';
  ELSIF verb = 'final' THEN
    selected := choice;
    outcome := 'final-' || selected;
  ELSIF verb IN ('save','clear') THEN
    UPDATE offer SET saved = CASE WHEN verb = 'save' THEN choice END, version = version + 1 WHERE id = d;
    outcome := 'v' || (current_offer.version + 1);
  ELSE RAISE EXCEPTION 'unrecognized fixture operation';
  END IF;
  IF selected IS NOT NULL THEN
    UPDATE offer SET resolved = selected, resolved_at = arb_time WHERE id = d;
    INSERT INTO advance VALUES (d, selected);
  END IF;
  INSERT INTO receipt VALUES (d, op, body_key, outcome);
  RETURN outcome;
END $$;
