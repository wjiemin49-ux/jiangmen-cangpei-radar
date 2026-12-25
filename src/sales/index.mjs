import {renderSales} from "./part1.mjs";
import {preview, buildAction, buildStopAction} from "./part2.mjs";
import {makeSalesMount} from "./part3.mjs";

export const mount = makeSalesMount(renderSales, preview, buildAction, buildStopAction);
export {preview};
