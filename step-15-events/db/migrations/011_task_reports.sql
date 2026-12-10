-- Migration 011: Extend reports table for MCP Tasks lifecycle, progress, and input_required

ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS months INT NOT NULL DEFAULT 12,
  ADD COLUMN IF NOT EXISTS progress INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS progress_message TEXT;

ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_status_check;
ALTER TABLE reports
  ADD CONSTRAINT reports_status_check
  CHECK (status IN ('running', 'input_required', 'waiting_approval', 'published', 'refused', 'failed', 'cancelled'));
