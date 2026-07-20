export function main(): void {
  console.log('AutoVideo MVP scaffold initialized');
}

if (require.main === module) {
  main();
}

export * from "./orchestrator";
export * from "./server";
export * from "./engagement";
export * from "./providers";
export * from "./config";
export * from "./storage";
export * from "./health";
export * from "./publish";