/** The output of each write action. */
export const WRITTEN_FIELDS = [
  { key: 'action_id', label: 'Action ID' },
  { key: 'status', label: 'Status' },
  { key: 'url', label: 'URL', format: 'url' as const },
];

/** A second try can post a second time, so a retry is off until the person turns it on. */
export const NO_RETRY = { retryOnFailure: { defaultValue: false }, continueOnFailure: {} };
