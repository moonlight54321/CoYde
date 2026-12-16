export const latency = (ms) => {
  if (typeof ms !== 'number' || isNaN(ms)) return 'invalid';
  if (ms < 0 || !Number.isInteger(ms)) return 'invalid';
  if (ms < 100) return 'fast';
  if (ms < 500) return 'steady';
  return 'slow';
};
