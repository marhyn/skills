export const DAY = 864e5
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const monday = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x }
export const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
// The last Monday-to-Friday before today, so a Monday looks back over the weekend to Friday.
export const previousWorkday = (d) => { let x = dayStart(d); do x = addDays(x, -1); while (x.getDay() % 6 === 0); return x }
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
