-- 3-step live trickle safety sequence (Flip to Live -> Load Trickle -> LIVE TO FIRE).
-- Arming LIVE MODE alone no longer releases trickle sends: the queue processor also
-- requires trickle_fired_at, which only the "LIVE TO FIRE" step sets (after a signed
-- preflight). Disarming or re-arming clears it.
--
-- Requires 0121_outreach_live_optimizer (creates platform_runtime_settings). This is a
-- different table from autopilot_runtime (0117), which only holds campaign/niche state.
-- No "if exists" on the table: if 0121 was never applied this must fail, not silently no-op.

alter table platform_runtime_settings
  add column if not exists trickle_fired_at timestamptz;
