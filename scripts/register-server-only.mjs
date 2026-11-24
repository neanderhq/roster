// Lets CLI scripts import modules that start with `import "server-only"`.
import { register } from "node:module";

register("./server-only-loader.mjs", import.meta.url);
