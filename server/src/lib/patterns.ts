/**
 * Pattern for file paths (dockerfile location, docker compose location, etc.).
 * Allows alphanumeric, dots, hyphens, underscores, slashes, @, ~, and +,
 * and rejects ".." traversal segments.
 */
export const FILE_PATH_PATTERN = /^(?!.*\/\.\.(?:\/|$))\/[a-zA-Z0-9._\-/~@+]+$/;

/**
 * Pattern for directory paths (base_directory, publish_directory, etc.).
 * Like FILE_PATH_PATTERN but also allows bare "/" (root directory).
 */
export const DIRECTORY_PATH_PATTERN = /^(?!.*\/\.\.(?:\/|$))\/([a-zA-Z0-9._\-/~@+]*)?$/;

/**
 * Pattern for lowercase fully qualified domain names (RFC 1035 / RFC 1123).
 * Labels are 1-63 chars (alphanumeric and hyphens, no leading/trailing hyphen),
 * no underscores (required by Let's Encrypt), and a 2-63 char TLD.
 */
export const DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
