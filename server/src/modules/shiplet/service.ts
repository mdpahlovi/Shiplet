import { type Actor } from "../../lib/access";
import { Instance } from "../service/instance";

export abstract class Shiplet {
    static async getResource(actor: Actor) {
        const pods = await Instance.list("shiplet", "shiplet");

        return {
            success: true,
            message: "Shiplet resources retrieved successfully",
            data: { pods },
        };
    }
}
