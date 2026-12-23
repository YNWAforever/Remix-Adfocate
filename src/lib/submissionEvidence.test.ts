import { describe, expect, it } from "vitest";
import { submissionInputError, SUBMISSION_INPUT_LIMITS } from "./submissionEvidence";

describe("submissionInputError", () => {
  it("accepts normal evidence and bounded metadata", () => {
    expect(submissionInputError(["https://example.test/work"], { caption: "ok" })).toBeNull();
  });

  it("rejects too many or oversized URLs", () => {
    expect(submissionInputError(Array.from({ length: SUBMISSION_INPUT_LIMITS.urls + 1 }, () => "https://x")))
      .toBe("too_many_urls");
    expect(submissionInputError([`https://example.test/${"x".repeat(SUBMISSION_INPUT_LIMITS.urlLength)}`]))
      .toBe("url_too_long");
  });

  it("rejects non-object or oversized submission data", () => {
    expect(submissionInputError(["https://example.test/work"], [])).toBe("invalid_submission_data");
    expect(submissionInputError(["https://example.test/work"], "text")).toBe("invalid_submission_data");
    expect(submissionInputError(["https://example.test/work"], { note: "x".repeat(SUBMISSION_INPUT_LIMITS.submissionData) }))
      .toBe("invalid_submission_data");
  });
});
