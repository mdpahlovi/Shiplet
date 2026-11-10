import crypto from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import type { UploadModel } from "./model";

export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.resolve(import.meta.dir, "../../../uploads");

export const ensureUploadDir = async () => {
    if (!existsSync(UPLOAD_DIR)) {
        await fs.mkdir(UPLOAD_DIR, { recursive: true });
    }
};

export function generateFileName(name: string): string {
    const safeName = path.basename(name);
    const rawExt = path.extname(safeName);

    const base = path
        .basename(safeName, rawExt)
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 50);

    const unique = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

    return base ? `${base}_${unique}${rawExt}` : `${unique}${rawExt}`;
}

export function extractFileName(urlOrPath: string): string {
    if (!urlOrPath || typeof urlOrPath !== "string") return "";
    let clean = urlOrPath.trim();
    if (clean.startsWith("http://") || clean.startsWith("https://")) {
        try {
            clean = new URL(clean).pathname;
        } catch {
            // fallback to original string
        }
    }
    // Remove query params or hash if present
    clean = clean.split("?")[0].split("#")[0];
    return path.basename(clean);
}

export abstract class Upload {
    static async upload(body: UploadModel["uploadBody"]) {
        await ensureUploadDir();

        const urls: string[] = [];

        for (const file of body.file) {
            const fileName = generateFileName(file.name);
            const destinationPath = path.resolve(UPLOAD_DIR, fileName);

            const buffer = await file.arrayBuffer();
            await Bun.write(destinationPath, buffer);

            urls.push(`/uploads/${fileName}`);
        }

        return {
            success: true,
            message: "Files uploaded successfully",
            data: urls,
        };
    }

    static async delete(body: UploadModel["deleteBody"]) {
        await ensureUploadDir();

        for (const url of body.urls) {
            const fileName = extractFileName(url);
            if (!fileName || fileName === "." || fileName === "..") continue;

            const filePath = path.resolve(UPLOAD_DIR, fileName);

            // Prevent path traversal
            if (!filePath.startsWith(UPLOAD_DIR)) {
                continue;
            }

            try {
                if (existsSync(filePath)) {
                    await fs.unlink(filePath);
                }
            } catch (err) {
                console.error(`Failed to delete file: ${filePath}`, err);
            }
        }

        return {
            success: true,
            message: "Files deleted successfully",
        };
    }
}
