/** Ids of the Home lines (a-home-lines-1224) in precedence order; on their own so useUserTier does not load the exam calendar. */
export const HOME_LINE_IDS = ["g1", "g2", "h1", "h3"] as const;
export type HomeLineId = (typeof HOME_LINE_IDS)[number];
