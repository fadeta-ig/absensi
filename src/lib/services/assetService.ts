// Re-export all modularized functions
export * from "./assets/access";
export * from "./assets/labels";
export * from "./assets/queries";
export * from "./assets/commands";
export * from "./assets/inspections";
export * from "./assets/mappers";

// Re-export shared types and domain error from the canonical source (no duplication)
export { AssetDomainError } from "./assets/types";
export type { InspectionChecklist, InspectionResult, PublicAssetInfo } from "./assets/types";
