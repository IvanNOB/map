// Redirect only this child process to the test double.
export function resolve(specifier, context, nextResolve) {
  if (specifier === 'firebase-admin/app' || specifier === 'firebase-admin/firestore')
    return {url:new URL('./index.js', import.meta.url).href, shortCircuit:true};
  return nextResolve(specifier,context);
}
