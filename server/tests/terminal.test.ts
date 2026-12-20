import { describe, expect, test } from "bun:test";
import { buildShellCommand, parseExitStatus } from "../src/modules/terminal/session";

describe("buildShellCommand", () => {
    test("returns bash-with-sh fallback for auto", () => {
        expect(buildShellCommand("auto")).toEqual([
            "/bin/sh",
            "-c",
            'export TERM="${TERM:-xterm-256color}"; if command -v bash >/dev/null 2>&1; then exec bash; fi; exec sh',
        ]);
    });

    test("returns explicit shell binary", () => {
        expect(buildShellCommand("/bin/bash")).toEqual(["/bin/bash"]);
        expect(buildShellCommand("/bin/sh")).toEqual(["/bin/sh"]);
    });
});

describe("parseExitStatus", () => {
    test("maps Success status to exit code 0", () => {
        expect(parseExitStatus({ status: "Success" })).toBe("Process exited with code 0");
    });

    test("extracts integer ExitCode cause", () => {
        expect(
            parseExitStatus({
                status: "Failure",
                reason: "NonZeroExitCode",
                details: {
                    causes: [{ reason: "ExitCode", message: "7" }],
                },
            }),
        ).toBe("Process exited with code 7");
    });

    test("falls back to status message for other failures", () => {
        expect(
            parseExitStatus({
                status: "Failure",
                message: "container not found",
            }),
        ).toBe("container not found");
    });

    test("uses default message when failure has no message", () => {
        expect(parseExitStatus({ status: "Failure" })).toBe("Command failed");
    });
});
