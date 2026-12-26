/**
 * The data source the environment asks for. DATA_SOURCE wins when set.
 * Otherwise it is `demo` only when neither Langfuse key is present: with one
 * key, someone meant to use Langfuse and should be told what is missing.
 */
export function dataSourceKind(
  env: Record<string, string | undefined>,
): string {
  if (env.DATA_SOURCE) return env.DATA_SOURCE;
  return env.LANGFUSE_PUBLIC_KEY || env.LANGFUSE_SECRET_KEY
    ? "langfuse"
    : "demo";
}
