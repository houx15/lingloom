/** §5.6 / AC-5.10 — show the mnemonic entry once a card has lapsed 3 or more times. */
export const LEECH_THRESHOLD = 3;
export const shouldOfferMnemonic = (lapses: number) => lapses >= LEECH_THRESHOLD;
