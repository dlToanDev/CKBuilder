import {
  hexFrom,
  Transaction,
  hashTypeToBytes,
} from "@ckb-ccc/core";

import { readFileSync } from "fs";

import {
  Resource,
  Verifier,
  DEFAULT_SCRIPT_ALWAYS_SUCCESS,
  DEFAULT_SCRIPT_CKB_JS_VM,
} from "ckb-testtool";

const MAX_U64 = (1n << 64n) - 1n;

function encodeCounter(value: bigint) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(value);

  return hexFrom("0x" + buffer.toString("hex"));
}

function createVerifier(
  inputData: string[],
  outputData: string[],
) {
  const resource = Resource.default();

  const alwaysSuccessCell = resource.mockCell(
    resource.createScriptUnused(),
    undefined,
    hexFrom(readFileSync(DEFAULT_SCRIPT_ALWAYS_SUCCESS)),
  );

  const alwaysSuccessScript = resource.createScriptByData(
    alwaysSuccessCell,
    "0x",
  );

  const jsCell = resource.mockCell(
    resource.createScriptUnused(),
    undefined,
    hexFrom(
      readFileSync("../on-chain-script/dist/index.bc"),
    ),
  );

  const jsScript = resource.createScriptByData(
    jsCell,
    "0x",
  );

  const mainCell = resource.mockCell(
    resource.createScriptUnused(),
    undefined,
    hexFrom(readFileSync(DEFAULT_SCRIPT_CKB_JS_VM)),
  );

  const counterScript = resource.createScriptByData(
    mainCell,
    hexFrom(
      "0x0000" +
        jsScript.codeHash.slice(2) +
        hexFrom(
          hashTypeToBytes(jsScript.hashType),
        ).slice(2) +
        "00".repeat(32),
    ),
  );

  const inputs = inputData.length
    ? inputData.map((data) =>
        Resource.createCellInput(
          resource.mockCell(
            alwaysSuccessScript,
            counterScript,
            hexFrom(data),
          ),
        ),
      )
    : [
        Resource.createCellInput(
          resource.mockCell(alwaysSuccessScript),
        ),
      ];

  const outputs = outputData.length
    ? outputData.map(() =>
        Resource.createCellOutput(
          alwaysSuccessScript,
          counterScript,
        ),
      )
    : [
        Resource.createCellOutput(alwaysSuccessScript),
      ];

  const tx = Transaction.from({
    cellDeps: [
      Resource.createCellDep(alwaysSuccessCell, "code"),
      Resource.createCellDep(jsCell, "code"),
      Resource.createCellDep(mainCell, "code"),
    ],
    inputs,
    outputs,
    outputsData: outputData.length
      ? outputData.map((data) => hexFrom(data))
      : [hexFrom("0x")],
  });

  return Verifier.from(resource, tx);
}

async function verify(
  input: string[],
  output: string[],
  expectedCode: number,
) {
  const verifier = createVerifier(input, output);

  console.log(`Input Data: ${input.join(", ") || "None"}`);
  console.log(`Output Data: ${output.join(", ") || "None"}`);
  console.log(`Expected Exit Code: ${expectedCode}`);

  if (expectedCode === 0) {
    await verifier.verifySuccess(true);
    console.log("Script Validation: ACCEPTED");
  } else {
    await verifier.verifyFailure(expectedCode, true);
    console.log("Script Validation: REJECTED");
  }

  console.log("Test Result: PASS");
}

describe("Valid Counter Operations", () => {
  test("Initialization: None -> 0", async () => {
    await verify([], [encodeCounter(0n)], 0);
  });

  test("Valid Increment: 10 -> 11", async () => {
    await verify([encodeCounter(10n)], [encodeCounter(11n)], 0);
  });

  test("Sequential Increment: 11 -> 12", async () => {
    await verify([encodeCounter(11n)], [encodeCounter(12n)], 0);
  });
});

describe("Invalid Counter Operations", () => {
  test("Invalid Increment: 10 -> 15", async () => {
    await verify([encodeCounter(10n)], [encodeCounter(15n)], 12);
  });

  test("Decrement: 10 -> 9", async () => {
    await verify([encodeCounter(10n)], [encodeCounter(9n)], 12);
  });

  test("Unchanged Counter: 10 -> 10", async () => {
    await verify([encodeCounter(10n)], [encodeCounter(10n)], 12);
  });

  test("Invalid Output Data Length", async () => {
    await verify([encodeCounter(10n)], ["0x01"], 11);
  });

  test("Invalid Input Data Length", async () => {
    await verify(["0x01"], [encodeCounter(11n)], 11);
  });

  test("Invalid Initialization: None -> 5", async () => {
    await verify([], [encodeCounter(5n)], 13);
  });

  test("Cell Destruction", async () => {
    await verify([encodeCounter(10n)], [], 10);
  });

  test("Duplicate Output Cells", async () => {
    await verify(
      [encodeCounter(10n)],
      [encodeCounter(11n), encodeCounter(11n)],
      10,
    );
  });

  test("Counter Overflow", async () => {
    await verify([encodeCounter(MAX_U64)], [encodeCounter(0n)], 14);
  });
});
