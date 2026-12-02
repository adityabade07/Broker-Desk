CREATE TABLE login_attempts (id bigserial PRIMARY KEY, ip text NOT NULL, kind text NOT NULL CHECK (kind IN ('LOGIN_FAIL','RESET_REQUEST')), created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX login_attempts_lookup ON login_attempts (ip, kind, created_at);
