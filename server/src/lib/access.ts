import { and, asc, eq, or, type Column } from "drizzle-orm";
import { db } from "../database";
import { member, user } from "../database/schema";
import { Session } from "./auth";
import { Forbidden, NotFound } from "./errors";

/** The authenticated user acting within their active organization. */
export type Actor = {
    userId: string;
    organizationId: string;
};

export function getActor({ user, session }: Session): Actor {
    if (!session.activeOrganizationId) throw new Forbidden("No active organization");
    return { userId: user.id, organizationId: session.activeOrganizationId };
}

/** Organization-scoped resources that may be private to their creator or shared with the organization. */
type ScopedTable = {
    organizationId: Column;
    userId: Column;
    shared: Column;
};

/** SQL filter: resources in the actor's organization that are shared or owned by the actor. */
export const visibleTo = (table: ScopedTable, actor: Actor) =>
    and(eq(table.organizationId, actor.organizationId), or(eq(table.shared, true), eq(table.userId, actor.userId)));

const MANAGER_ROLES = ["owner", "admin"];

export async function isOrganizationManager(actor: Actor) {
    const [row] = await db
        .select({ role: member.role })
        .from(member)
        .where(and(eq(member.organizationId, actor.organizationId), eq(member.userId, actor.userId)))
        .limit(1);

    // better-auth stores multiple roles as a comma separated list
    return !!row && row.role.split(",").some((role) => MANAGER_ROLES.includes(role.trim()));
}

/** Only the creator of a resource or an organization owner/admin can modify it. */
export async function assertCanManage(actor: Actor, ownerUserId: string) {
    if (ownerUserId === actor.userId) return;
    if (await isOrganizationManager(actor)) return;
    throw new Forbidden("You do not have permission to modify this resource");
}

export async function getOrganizationOwnerEmail(organizationId: string): Promise<string> {
    const rows = await db
        .select({ role: member.role, email: user.email })
        .from(member)
        .innerJoin(user, eq(member.userId, user.id))
        .where(eq(member.organizationId, organizationId))
        .orderBy(asc(member.createdAt));

    const owner = rows.find((row) => row.role.split(",").some((role) => role.trim() === "owner"));
    if (!owner) throw new NotFound("Organization owner not found");
    return owner.email;
}
