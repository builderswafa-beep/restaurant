/** Cookie that remembers which restaurant a device's staff sign in to, so they never type its code. */
export const STAFF_RESTAURANT_COOKIE = "dineos_staff_restaurant";
/** Restaurant codes (slugs) accepted from that cookie and the sign-in URL. */
export const RESTAURANT_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const STAFF_RESTAURANT_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
