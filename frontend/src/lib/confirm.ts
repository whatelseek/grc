/** Shared confirmation dialog to avoid duplicating `confirmAction` in multiple pages. */
export function confirmAction(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.confirm(message)) {
      resolve(true);
    } else {
      resolve(false);
    }
  });
}