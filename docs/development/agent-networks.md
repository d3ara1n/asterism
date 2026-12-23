# Agent networks

Mesh is a communication resource connecting agents across sessions. Each Mesh belongs to one session and can select one shared channel. The channel directory can be empty. Channels have stable internal identities and editable display names. Channel selection and task descriptions are current resource data; timeline navigation reconstructs links without restoring that data. The selection is active only while its ID exists in the directory. Deleting the directory entry disconnects all Mesh resources selecting it without rewriting their links or data, including for sessions restored later.

Templates capture the selected channel ID, not task descriptions, connection-management permission, or the channel directory. A template instance references the existing channel; it does not create one. Explicit joins, switches, and disconnections append a record with the channel names at the time of the change. These records describe changes rather than driving current membership, and restoring a template selection is initialization, not a recorded switch.

## Direction and access

Access to Mesh tools is independent of eligibility for membership. A Reactor can discover, message and investigate Agents without owning a profile or a return address. Exposing an agent to a connected Mesh adds that agent to the channel's reachable members. The two directions remain independent. Receiving a message neither creates a link nor provides a return route.

Channel discovery shows names and IDs even before joining. Reading members requires the channel selected at the request boundary. Inspection shows the current connection, not the captured access of an in-progress request. Allowing agents to change the connection is a separate, per-Mesh setting, disabled by default: a change affects all agents using or exposed through that Mesh.

The Mesh implementation captures its connection state and member references at the model request boundary. Channel switches, deletion, and membership changes affect subsequent requests. A captured reference still resolves through ordinary agent lifecycle validation: removal, session sleep, or archival can make the target unavailable. Sleeping and archived sessions have no runtime membership; wake or restoration rebuilds it from saved links. Mutable task descriptions are read at handling time from the captured exposure paths.

Channel access does not grant direct access to the target agent's other resources. Mesh resolves targets before invoking public agent input or investigation capabilities. The Agent domain owns message admission, execution, and saved-record investigation.

## Member identity

Internal agent identity deduplicates exposure through multiple Mesh resources. The last exposure path leaving a channel ends membership. Card counts and model listings use the same distinct member set.

Model addressing uses the exact agent title and a numeric disambiguator scoped to the channel and title. Zero is the omitted default. New collisions consume increasing numbers; removal leaves gaps and never renumbers remaining members. When the name has no remaining members, its allocation state is discarded. Renaming an agent moves it into the new title's allocation group. Numbering persists across application restart, but is not permanent identity.

## Profiles and presentation

Agent titles and configured types remain Agent-owned facts. Editable task descriptions belong to a Mesh and agent pair. Switching channels retains those local descriptions; different Mesh resources can describe different tasks for the same agent.

Listings expose each agent once with its numeric ID, title, configured type, and distinct descriptions from the channel's exposure paths. Self-profile queries read only the caller's description on the selected Mesh. For an Agent, the member ID describes reachability across the channel; publication of its local description depends on exposure through this specific Mesh. A Reactor or pool has no self-profile.

Mesh cards share the channel directory and show deduplicated member counts. Card visibility has no effect on membership. Resource attachment lifetimes and current session links determine which exposure paths exist.
