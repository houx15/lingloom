export function shouldResetLocal(ownerId: string | null, userId: string, hasLoginIntent: boolean) {
  return (ownerId !== null && ownerId !== userId) || (ownerId === null && !hasLoginIntent);
}
