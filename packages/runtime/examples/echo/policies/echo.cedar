// Demo policies for the echo system: clerks may read; clerks may request writes (base policies add the approval).
@id("echo-clerks-read")
permit (principal in Group::"clerks", action == Action::"read", resource in System::"echo");

@id("echo-clerks-write")
permit (principal in Group::"clerks", action == Action::"write", resource in System::"echo");
