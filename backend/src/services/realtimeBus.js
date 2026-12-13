/**
 * Simple Server-Sent Events (SSE) real-time event bus keyed by userId.
 */
const subscribers = new Map();

export function subscribeUserStream(userId, res) {
  if (!subscribers.has(userId)) {
    subscribers.set(userId, new Set());
  }
  subscribers.get(userId).add(res);

  return () => {
    const set = subscribers.get(userId);
    if (set) {
      set.delete(res);
      if (set.size === 0) subscribers.delete(userId);
    }
  };
}

export function broadcastToUser(userId, eventName, payload) {
  const set = subscribers.get(userId);
  if (!set || set.size === 0) return;
  const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) {
    try {
      res.write(message);
    } catch {
      set.delete(res);
    }
  }
}
