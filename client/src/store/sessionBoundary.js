// Reject results from an earlier login, without treating bearer renewal as a logout.
export function createSessionBoundaryMiddleware() {
  let generation = 0;
  const requests = new Map();
  return () => next => action => {
    if (action.type === 'auth/clearAccessToken') generation++;
    const id = action.meta?.requestId;
    if (id && action.meta.requestStatus === 'pending') requests.set(id, generation);
    if (id && ['fulfilled','rejected'].includes(action.meta.requestStatus)) {
      const startedIn = requests.get(id);
      requests.delete(id);
      if (startedIn !== undefined && startedIn !== generation) return action;
    }
    return next(action);
  };
}
