/**
 * Fired in the browser after a yes or a no to news was saved in Settings. It
 * can lift or restore an Intercom row on the do-not-email list, and that list
 * also holds the learner's reminders, so the reminder cards read their state
 * again. Home needs no event: nobody with a row on that list is asked there.
 */
export const NEWS_CONSENT_CHANGED = "medpruef:newsConsentChanged";
