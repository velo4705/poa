# Scale: the user's PC decides, not POA

POA does not reject a game or application because it is megabytes or gigabytes.
There is no hard-coded input-size limit. Feasibility is a function of the host's
CPU, RAM, disk and the time the operator is willing to spend — all measurable.

## `poa.scale_check`

Reports the real budget for an input:

```
input 178.4 MiB (1.2% of host RAM), in-memory path, 14 CPU(s), 6.11 GiB free RAM.
No POA size cap — host resources decide.
```

Fields: `noSizeCap: true`, host CPU count, total/free RAM, effective build timeout,
streaming threshold, and all operator overrides.

## Budgets are operator-controlled

| Env var | Controls | Default |
|---|---|---|
| `POA_MAX_BUILD_MS` | build timeout | 4 hours |
| `POA_DECOMPILE_MAX_FUNCTIONS` | Ghidra function budget | 40 |
| `POA_STREAM_THRESHOLD_BYTES` | when to use streaming/chunked paths | 256 MiB |
| `POA_LIFT_TIMEOUT_MS` | lifter timeout | tool default |
| `POA_VERIFY_TIMEOUT_MS` | verify timeout | tool default |

Large titles: raise the budgets; add swap/disk for multi-GB payloads. POA will
report a measured `scaleNote` on build/decompile results rather than a refusal.

## Streaming strategy

- Manifest/format sniffing reads only a 1 MiB header (`src/manifest.ts`).
- Resource carving and byte searches use chunked/indexed reads where possible.
- Installer ports copy payloads with fixed-size buffers (64 KiB), file by file —
  tested with the 133-file, 65 MB Epson payload; the same path handles GB trees.
- Big-endian/big-iron targets are planned via `poa.port_matrix`; build work is
  bounded by the host, not by POA.

## Honesty

"No size cap" does not mean "instant" or "lossless". A 100 GB game with DirectX,
anti-cheat and GPU shaders still needs source/specs, adapters and a long build.
POA's promise is that size alone never stops the attempt, and every limitation
is declared — never silently dropped.
