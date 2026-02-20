/**
 * ============================================================
 * TIME UTILITIES
 * ============================================================
 * 
 * Helper functions for working with hour buckets and time ranges.
 */

/**
 * Time range with start and end
 */
export interface TimeRange {
  start: Date;
  end: Date;
}

/**
 * Get the hour bucket for a given time
 * 
 * Example: 
 *   Input:  2026-02-15T14:35:22Z
 *   Output: 2026-02-15T14:00:00Z
 * 
 * @param date - Date to get bucket for (defaults to previous hour)
 */
export function getHourBucket(date?: Date): string {
  const d = date ? new Date(date) : new Date();
  
  // If no date provided, use previous complete hour
  if (!date) {
    d.setHours(d.getHours() - 1);
  }
  
  // Truncate to start of hour
  d.setMinutes(0, 0, 0);
  
  // Format: 2026-02-15T14:00:00Z
  return d.toISOString().substring(0, 14) + '00:00Z';
}

/**
 * Get the time range for an hour bucket
 * 
 * Example:
 *   Input:  "2026-02-15T14:00:00Z"
 *   Output: { start: 14:00:00, end: 15:00:00 }
 */
export function getTimeRange(hourBucket: string): TimeRange {
  const start = new Date(hourBucket);
  const end = new Date(start);
  end.setHours(end.getHours() + 1);
  
  return { start, end };
}

/**
 * Parse a relative time string like "7d" or "24h"
 * 
 * @returns TimeRange from (now - duration) to now
 */
export function parseRelativeTime(input: string): TimeRange {
  const match = input.match(/^(\d+)(h|d)$/);
  if (!match) {
    throw new Error(`Invalid format: ${input}. Use "7d" or "24h"`);
  }
  
  const amount = parseInt(match[1], 10);
  const unit = match[2];
  
  const end = new Date();
  end.setMinutes(0, 0, 0);  // Truncate to hour
  
  const start = new Date(end);
  if (unit === 'h') {
    start.setHours(start.getHours() - amount);
  } else {
    start.setDate(start.getDate() - amount);
  }
  
  return { start, end };
}

/**
 * Get list of hour buckets between two dates
 */
export function getHoursBetween(start: Date, end: Date): string[] {
  const hours: string[] = [];
  const current = new Date(start);
  
  while (current < end) {
    hours.push(getHourBucket(current));
    current.setHours(current.getHours() + 1);
  }
  
  return hours;
}
