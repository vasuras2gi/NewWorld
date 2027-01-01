// The clock runs slowly by day and fast by night, so daylight gets twice the real time of night.
// "Daylight" is what looks like day on screen: the sun high enough that the lamps are mostly off.
const EDGE = 0.1; // sun height where DayNightCycle is half way between day and night
const DAY_PART = 0.5 - Math.asin(EDGE) / Math.PI; // share of the 24 h clock
const DAY_RATE = DAY_PART * 1.5, NIGHT_RATE = (1 - DAY_PART) * 3;

export const isDaylight = (time) => Math.sin((time - 0.25) * Math.PI * 2) > EDGE;

/** time 0..1 (0.5 = noon), step = how far an even clock would move */
export const advanceClock = (time, step) => (time + step * (isDaylight(time) ? DAY_RATE : NIGHT_RATE)) % 1;
