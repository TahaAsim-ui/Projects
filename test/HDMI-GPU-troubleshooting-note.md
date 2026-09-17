# HDMI / NVIDIA GPU troubleshooting note

Date: 2026-07-19

## User constraint

Do not uninstall, update, delete, disable, restart, or otherwise modify devices or drivers without explicit user approval. Diagnostics performed so far were read-only.

## Hardware and current findings

- Laptop discrete GPU: NVIDIA GeForce RTX 5050 Laptop GPU
  - Hardware ID: `PCI\VEN_10DE&DEV_2D98&SUBSYS_0D351028`
  - Currently identified as: Microsoft Basic Display Adapter
  - Current driver: Microsoft `display.inf`, version `10.0.26100.1` (2006-06-21)
  - Device Manager status: Code 10 (`CM_PROB_FAILED_START`)
  - Problem status: `0xC01E0438`
  - Current service: `BasicDisplay`
  - NVIDIA `nvlddmkm` display-driver service was absent
- Integrated GPU: Intel(R) Graphics
  - Hardware ID: `PCI\VEN_8086&DEV_A7AB&SUBSYS_0D351028`
  - Intel driver: `32.0.101.7082` (2025-12-01)
  - Device Manager status: healthy, code 0
- Active display: integrated BOE `NE16N42`, 2560x1600
- Previously known but currently disconnected displays:
  - MSI MAG275CQF (`MONITOR\MSI7CD0`)
  - LG TV (`MONITOR\GSM0001`)

## Likely cause

Disconnecting HDMI did not itself remove the driver. The Windows device setup log showed that an automatic cleanup operation launched as `cleanmgr.exe /autocleanstoragesense` unconfigured the NVIDIA RTX 5050 driver, unpublished `oem201.inf`, and unregistered the `nvdmegpu.inf` display package on July 17. When Windows configured the GPU again on July 19, only the generic Microsoft Basic Display Adapter driver was available. The HDMI port is likely routed through the NVIDIA GPU, explaining why the internal Intel-driven panel works while HDMI does not.

Driver Store checks found only the Intel package in the Display class. No compatible NVIDIA display INF was available to the RTX 5050. NVIDIA audio/auxiliary packages do not substitute for the missing display driver.

## After Dell SupportAssist updates

The most recent read-only check still showed the RTX 5050 as Microsoft Basic Display Adapter with Code 10. Windows had these restart-pending indicators:

- Component Based Servicing `RebootPending`: true
- `PendingFileRenameOperations`: true

No restart was performed by the assistant.

## Agreed next steps

1. Save open work.
2. Disconnect HDMI.
3. Use **Start > Power > Restart** (not Shut down).
4. Sign in and wait about two minutes.
5. Before reconnecting HDMI, run read-only checks again to confirm:
   - Device name is `NVIDIA GeForce RTX 5050 Laptop GPU`
   - Device Manager problem code is 0
   - Driver provider is NVIDIA, not Microsoft
   - The `nvlddmkm` service exists/loads
6. If healthy, power on the external monitor, select the correct HDMI input, reconnect HDMI, and use **Win+P > Extend**.
7. If it remains Microsoft Basic Display Adapter or Code 10, SupportAssist did not successfully bind the NVIDIA display driver. Discuss a manual Dell NVIDIA driver installation before making any change.

