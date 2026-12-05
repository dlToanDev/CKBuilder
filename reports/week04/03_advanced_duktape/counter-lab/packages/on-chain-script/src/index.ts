import * as bindings from "@ckb-js-std/bindings";

const SUCCESS = 0;
const ERROR_CELL_COUNT = 10;
const ERROR_DATA_LENGTH = 11;
const ERROR_INVALID_INCREMENT = 12;
const ERROR_INITIAL_VALUE = 13;
const ERROR_OVERFLOW = 14;
const ERROR_SYSCALL = 15;

const MAX_U64 = (1n << 64n) - 1n;

function loadData(
  index: number,
  source: typeof bindings.SOURCE_GROUP_INPUT
): ArrayBuffer | null {
  try {
    return bindings.loadCellData(index, source);
  } catch (error) {
    const err = error as { errorCode?: number };
    if (Number(err.errorCode) === Number(bindings.INDEX_OUT_OF_BOUND)) {
      return null;
    }
    throw error;
  }
}

function main(): number {
  console.log("=== CKBuilder Counter Type Script ===");

  const input = loadData(0, bindings.SOURCE_GROUP_INPUT);
  const output = loadData(0, bindings.SOURCE_GROUP_OUTPUT);

  if (
    output === null ||
    loadData(1, bindings.SOURCE_GROUP_INPUT) !== null ||
    loadData(1, bindings.SOURCE_GROUP_OUTPUT) !== null
  ) {
    console.log("Invalid Cell count");
    return ERROR_CELL_COUNT;
  }

  if (
    output.byteLength !== 8 ||
    (input !== null && input.byteLength !== 8)
  ) {
    console.log("Invalid counter data length");
    return ERROR_DATA_LENGTH;
  }

  const next = new DataView(output).getBigUint64(0, true);

  if (input === null) {
    console.log(`Initial counter: ${next}`);
    return next === 0n ? SUCCESS : ERROR_INITIAL_VALUE;
  }

  const previous = new DataView(input).getBigUint64(0, true);

  console.log(`Previous Counter: ${previous}`);
  console.log(`New Counter: ${next}`);

  if (previous === MAX_U64) {
    console.log("Counter overflow");
    return ERROR_OVERFLOW;
  }

  if (next !== previous + 1n) {
    console.log("Validation: REJECTED");
    return ERROR_INVALID_INCREMENT;
  }

  console.log("Validation: ACCEPTED");
  return SUCCESS;
}

let result: number;

try {
  result = main();
} catch (error) {
  console.log(`Unexpected syscall error: ${error}`);
  result = ERROR_SYSCALL;
}

bindings.exit(result);
