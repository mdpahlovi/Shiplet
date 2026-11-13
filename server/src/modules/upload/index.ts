import { Elysia, t } from "elysia";
import { auth } from "../auth";
import { UploadModel } from "./model";
import { Upload } from "./service";

export const upload = new Elysia({ name: "upload", prefix: "api" })
    .use(auth)
    .post("/upload", ({ body }) => Upload.upload(body), {
        auth: true,
        body: UploadModel.uploadBody,
        response: {
            200: UploadModel.uploadResponse,
            400: t.Object({ code: t.String(), message: t.String() }),
        },
        detail: {
            tags: ["Upload"],
            summary: "Upload multiple files",
            description: "Uploads multiple files using multipart/form-data and returns an array of their URLs.",
        },
    })
    .delete("/upload", ({ body }) => Upload.delete(body), {
        auth: true,
        body: UploadModel.deleteBody,
        response: {
            200: UploadModel.deleteResponse,
            400: t.Object({ code: t.String(), message: t.String() }),
        },
        detail: {
            tags: ["Upload"],
            summary: "Delete uploaded files",
            description: "Deletes files from the local uploads directory using an array of file URLs.",
        },
    });
