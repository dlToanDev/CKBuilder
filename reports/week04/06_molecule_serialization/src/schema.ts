import { mol } from "@ckb-ccc/core";

export const BuilderProfile = mol.table({
    id: mol.Uint32LE,
    score: mol.Uint64LE,
    name: mol.Bytes,
    active: mol.Uint8,
});

export const sampleProfile = {
    id: 1n,
    score: 100n,
    name: Buffer.from("CKBuilder", "utf8"),
    active: 1n,
};
