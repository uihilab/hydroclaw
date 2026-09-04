// Every native JS skill should export a 'run' function
export async function run(payload) {
  return `Retrieved generalized JS data for basin: ${payload.basin}`;
}
