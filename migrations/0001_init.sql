CREATE TABLE users (
  id TEXT PRIMARY KEY,
  is_guest INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE topics (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  name TEXT NOT NULL
);

CREATE TABLE study_logs (
  id INTEGER PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  studied_on TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('study','revision')),
  minutes INTEGER NOT NULL CHECK (minutes > 0)
);

CREATE INDEX idx_topics_user ON topics(user_id);
CREATE INDEX idx_logs_topic_date ON study_logs(topic_id, studied_on);
