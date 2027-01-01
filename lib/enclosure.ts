/**
 * Whether a letter says something comes with it. Such a letter does not go without a file: the Tasks form asks for
 * it, and the server refuses the send. "Enclosed" about land (a fenced strip) is not an enclosure, nor is a question
 * ("please attach", "could you enclose").
 */
const CLAIMS = [
  /\b(?:we|i)(?:'ve| have|'m| am| are|'re| also| now)*\s+(?:enclos(?:e|ed|ing)|attach(?:ed|ing)?)\b/i,
  /\b(?:please find|find|is|are)\s+(?:enclosed|attached)\b(?!\s+(?:by|with|to (?:the|a) (?:land|property|house|building|wall)))/i,
  /\b(?:the|this)\s+(?:enclosed|attached)\s+(?!land|garden|area|strip|yard|plot|space)\w+/i,
  /\band\s+enclose\b/i,
];
export const claimsEnclosure = (body: string): boolean => CLAIMS.some((re) => re.test(body));
