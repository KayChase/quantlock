// Public free-check limits. Generous enough for a real visitor, tight enough
// that the checker can't be used to hammer someone else's server.
export const freeCheckLimits = {
  perIpPerHour: 5,
  perIpPerDay: 20,
  // Each target is scanned at most this often; repeat requests reuse the result.
  reuseResultForMinutes: 15,
  perTargetPerHour: 6,
  globalPerHour: 500,
  resultTtlDays: 30,
} as const;
