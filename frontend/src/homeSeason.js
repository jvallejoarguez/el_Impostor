// Christmas home: 25 December to 2 January, both included, on the visitor's own clock.
export function christmasHomeOpen(now = new Date()) {
  const month = now.getMonth(), day = now.getDate()
  return month === 11 ? day >= 25 : month === 0 && day <= 2
}
