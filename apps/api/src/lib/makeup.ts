export function nextMakeupAttemptNumber(attempt: { attemptNumber: number; status: string; retakeGranted: boolean } | null) {
  return attempt?.status === "VOIDED" && attempt.retakeGranted ? attempt.attemptNumber + 1 : null;
}

export function countsTowardResults(status: string) {
  return status === "SUBMITTED" || status === "EXPIRED";
}
