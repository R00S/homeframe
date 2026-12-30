---
keywords: missing device, not in the list, cannot pick, unique id, unique_id, yaml, template sensor, entity not found
---
# Devices missing from the picker

When you pick a device in the admin, the list says how many of Home Assistant's devices it leaves out. Those have no ID of their own in Home Assistant (a **unique ID**), so Home Assistant keeps no record of them that Homeframe can read, and they can't be picked.

They are usually things written in Home Assistant's YAML files without a `unique_id`: template sensors, older lights and switches, and some helpers and scripts. They still work in Home Assistant. Home Assistant also won't let you rename them or move them to an area, for the same reason.

## Make one pickable

1. In Home Assistant, open the YAML file the device is written in.
2. Add a line `unique_id:` with any name of your own that no other device uses, for example:

   ```yaml
   template:
     - sensor:
         - name: "Laundry done"
           unique_id: laundry_done
           state: "{{ is_state('sensor.washer', 'off') }}"
   ```

3. Restart Home Assistant, or reload that part of it under **Developer tools → YAML**.
4. In Homeframe, open the picker again. The device is in the list within a minute.

A helper you make in Home Assistant's own screens (**Settings → Devices & services → Helpers**) always has a unique ID, so making it there instead of in YAML works too.
