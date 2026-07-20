import { promises as fs } from "node:fs";
import path from "node:path";

export const ensureDirectoryExists = async (directoryPath: string): Promise<void> => {
  await fs.mkdir(directoryPath, { recursive: true });
};

export const ensureFileExists = async (filePath: string): Promise<void> => {
  await ensureDirectoryExists(path.dirname(filePath));
  try {
    await fs.access(filePath);
  } catch {
    await fs.writeFile(filePath, "", "utf8");
  }
};

export const atomicWriteTextFile = async (filePath: string, contents: string): Promise<void> => {
  const tempFilePath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  await ensureDirectoryExists(path.dirname(filePath));
  await fs.writeFile(tempFilePath, contents, "utf8");
  await fs.rm(filePath, { force: true });
  await fs.rename(tempFilePath, filePath);
};
