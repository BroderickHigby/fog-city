// The HUD's money meter shows the saved wallet: every fare, the opening prize, race money and stakes. Its
// label says "Cash" (or "In the hole" below zero). "Shift total" is the daily and fare-run cards' word for
// one shift's money only, so the meter must not use it (two different "Shift total" numbers on screen).
export const WALLET_LABEL = 'Cash';
export const DEBT_LABEL = 'In the hole';
export const walletLabel = (cents) => (cents < 0 ? DEBT_LABEL : WALLET_LABEL);
