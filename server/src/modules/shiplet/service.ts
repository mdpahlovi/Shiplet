import { type Actor } from "../../lib/access";
import { namespace, release } from "../../lib/kubernetes";
import { Instance } from "../service/instance";

export abstract class Shiplet {
    static async getResource(actor: Actor) {
        const pods = await Instance.list(namespace, release);

        return {
            success: true,
            message: "Shiplet resources retrieved successfully",
            data: { pods },
        };
    }
}
