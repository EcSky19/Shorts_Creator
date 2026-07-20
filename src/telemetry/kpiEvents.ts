import {
  ContractValidationError,
  asRecord,
  expectLiteral,
  expectNumber,
  expectOneOf,
  expectString,
} from "../contracts";

export const KPI_EVENT_SCHEMA_VERSION = "1.0.0" as const;

export type KpiEventName =
  | "video.requested"
  | "video.generated"
  | "video.approved"
  | "video.rejected"
  | "video.generation_failed";

export interface KpiEventBase {
  schemaVersion: typeof KPI_EVENT_SCHEMA_VERSION;
  eventName: KpiEventName;
  occurredAt: string;
  requestId: string;
}

export interface VideoRequestedEvent extends KpiEventBase {
  eventName: "video.requested";
  payload: {
    platform: "tiktok" | "reels" | "shorts";
    durationSec: number;
  };
}

export interface VideoGeneratedEvent extends KpiEventBase {
  eventName: "video.generated";
  payload: {
    variantId: string;
    qualityScore: number;
    policyStatus: "pass" | "fail";
    generationMs: number;
  };
}

export interface VideoApprovedEvent extends KpiEventBase {
  eventName: "video.approved";
  payload: {
    variantId: string;
    acceptedWithoutTimelineEdits: boolean;
    manualEditSeconds: number;
  };
}

export interface VideoRejectedEvent extends KpiEventBase {
  eventName: "video.rejected";
  payload: {
    variantId: string;
    reasonTag: string;
  };
}

export interface VideoGenerationFailedEvent extends KpiEventBase {
  eventName: "video.generation_failed";
  payload: {
    stage: "script" | "voice" | "scenes" | "captions" | "music" | "render";
    errorCode: string;
    retriable: boolean;
  };
}

export type KpiEvent =
  | VideoRequestedEvent
  | VideoGeneratedEvent
  | VideoApprovedEvent
  | VideoRejectedEvent
  | VideoGenerationFailedEvent;

export const parseKpiEvent = (value: unknown): KpiEvent => {
  const root = asRecord(value, "KpiEvent");
  const schemaVersion = expectLiteral(
    root.schemaVersion,
    KPI_EVENT_SCHEMA_VERSION,
    "KpiEvent.schemaVersion",
  );
  const eventName = expectOneOf(
    root.eventName,
    [
      "video.requested",
      "video.generated",
      "video.approved",
      "video.rejected",
      "video.generation_failed",
    ],
    "KpiEvent.eventName",
  );
  const occurredAt = expectString(root.occurredAt, "KpiEvent.occurredAt", {
    nonEmpty: true,
  });
  const requestId = expectString(root.requestId, "KpiEvent.requestId", {
    nonEmpty: true,
  });
  const payload = asRecord(root.payload, "KpiEvent.payload");

  switch (eventName) {
    case "video.requested":
      return {
        schemaVersion,
        eventName,
        occurredAt,
        requestId,
        payload: {
          platform: expectOneOf(payload.platform, ["tiktok", "reels", "shorts"], "KpiEvent.payload.platform"),
          durationSec: expectNumber(payload.durationSec, "KpiEvent.payload.durationSec", {
            integer: true,
            min: 1,
            max: 600,
          }),
        },
      };
    case "video.generated":
      return {
        schemaVersion,
        eventName,
        occurredAt,
        requestId,
        payload: {
          variantId: expectString(payload.variantId, "KpiEvent.payload.variantId", {
            nonEmpty: true,
          }),
          qualityScore: expectNumber(payload.qualityScore, "KpiEvent.payload.qualityScore", {
            min: 0,
            max: 1,
          }),
          policyStatus: expectOneOf(payload.policyStatus, ["pass", "fail"], "KpiEvent.payload.policyStatus"),
          generationMs: expectNumber(payload.generationMs, "KpiEvent.payload.generationMs", {
            integer: true,
            min: 0,
          }),
        },
      };
    case "video.approved":
      if (typeof payload.acceptedWithoutTimelineEdits !== "boolean") {
        throw new ContractValidationError(
          "KpiEvent.payload.acceptedWithoutTimelineEdits",
          "expected a boolean",
        );
      }
      return {
        schemaVersion,
        eventName,
        occurredAt,
        requestId,
        payload: {
          variantId: expectString(payload.variantId, "KpiEvent.payload.variantId", {
            nonEmpty: true,
          }),
          acceptedWithoutTimelineEdits: payload.acceptedWithoutTimelineEdits,
          manualEditSeconds: expectNumber(payload.manualEditSeconds, "KpiEvent.payload.manualEditSeconds", {
            min: 0,
            max: 3600,
          }),
        },
      };
    case "video.rejected":
      return {
        schemaVersion,
        eventName,
        occurredAt,
        requestId,
        payload: {
          variantId: expectString(payload.variantId, "KpiEvent.payload.variantId", {
            nonEmpty: true,
          }),
          reasonTag: expectString(payload.reasonTag, "KpiEvent.payload.reasonTag", {
            nonEmpty: true,
          }),
        },
      };
    case "video.generation_failed":
      if (typeof payload.retriable !== "boolean") {
        throw new ContractValidationError("KpiEvent.payload.retriable", "expected a boolean");
      }
      return {
        schemaVersion,
        eventName,
        occurredAt,
        requestId,
        payload: {
          stage: expectOneOf(
            payload.stage,
            ["script", "voice", "scenes", "captions", "music", "render"],
            "KpiEvent.payload.stage",
          ),
          errorCode: expectString(payload.errorCode, "KpiEvent.payload.errorCode", {
            nonEmpty: true,
          }),
          retriable: payload.retriable,
        },
      };
    default:
      throw new ContractValidationError("KpiEvent.eventName", "unexpected value");
  }
};

