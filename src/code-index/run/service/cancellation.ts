export function requestCancellation(): Error {
  return Object.assign(new Error("Index request cancelled"), {
    name: "AbortError",
  });
}
