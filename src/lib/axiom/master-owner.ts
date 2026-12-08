/** Synthetic caller id for a verified master-owner cookie. Not a database user. */
export const MASTER_OWNER_ID = "master-owner";

export const MASTER_COOKIE = "axiom_master";

/** Browser cap for a persistent cookie. Renewed on each desk open. */
export const MASTER_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

/** `/master?unlock=<key>` bookmark: same 90-day desk pass as a normal unlock. */
export const MASTER_UNLOCK_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

/** HttpOnly master desk session after a validated bypass key (per device). */
export const MASTER_DESK_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

/** Owner key floor. 12+ keeps trivial keys out while allowing a strong human password. */
export const MASTER_KEY_MIN = 12;
