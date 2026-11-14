import { t, type UnwrapSchema } from "elysia";

const gitProviderType = t.Union([t.Literal("github"), t.Literal("gitlab")]);

const githubDetails = t.Object({
    id: t.String(),
    appName: t.Nullable(t.String()),
    appSlug: t.Nullable(t.String()),
    appId: t.Nullable(t.Number()),
    installationId: t.Nullable(t.String()),
    url: t.String(),
    installed: t.Boolean(),
});

const gitlabDetails = t.Object({
    id: t.String(),
    url: t.String(),
    internalUrl: t.Nullable(t.String()),
    applicationId: t.Nullable(t.String()),
    redirectUri: t.Nullable(t.String()),
    groupName: t.Nullable(t.String()),
    expiresAt: t.Nullable(t.Number()),
    connected: t.Boolean(),
    expired: t.Boolean(),
});

const gitProvider = t.Object({
    id: t.String(),
    name: t.String(),
    type: gitProviderType,
    shared: t.Boolean(),
    userId: t.String(),
    canManage: t.Boolean(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
    github: t.Nullable(githubDetails),
    gitlab: t.Nullable(gitlabDetails),
});

const repository = t.Object({
    id: t.String(),
    name: t.String(),
    fullName: t.String(),
    defaultBranch: t.String(),
    private: t.Boolean(),
    htmlUrl: t.String(),
    cloneUrl: t.String(),
});

const branch = t.Object({
    name: t.String(),
    commitSha: t.String(),
    protected: t.Boolean(),
});

export const GitProviderModel = {
    gitProviderType,
    githubDetails,
    gitlabDetails,
    gitProvider,
    repository,
    branch,
    params: t.Object({ id: t.String() }),
    branchesQuery: t.Object({ repo: t.String({ minLength: 1 }) }),
    updateBody: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
        shared: t.Optional(t.Boolean()),
    }),
    providerResponse: t.Object({ success: t.Boolean(), message: t.String(), data: gitProvider }),
    listResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(gitProvider) }),
    repositoriesResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(repository) }),
    branchesResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(branch) }),
    deleteResponse: t.Object({ success: t.Boolean(), message: t.String() }),
} as const;

export type GitProviderModel = {
    [k in keyof typeof GitProviderModel]: UnwrapSchema<(typeof GitProviderModel)[k]>;
};
