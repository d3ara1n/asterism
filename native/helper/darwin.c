#define _DARWIN_C_SOURCE
#include "helper.h"
#include <Security/Security.h>
#include <bsm/libbsm.h>
#include <libproc.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

/* Compare the running images, not the name or a path supplied by the client. */
static CFDataRef code_hash(SecCodeRef code) {
    CFDictionaryRef info = NULL;
    if (SecCodeCopySigningInformation(code, kSecCSDynamicInformation, &info)) return NULL;
    CFDataRef hash = CFDictionaryGetValue(info, kSecCodeInfoUnique);
    if (hash) CFRetain(hash);
    CFRelease(info);
    return hash;
}

int inspect_peer(void) {
    uid_t uid_peer;
    gid_t gid_peer;
    if (getpeereid(3, &uid_peer, &gid_peer) || uid_peer != geteuid()) return 1;
    audit_token_t token;
    socklen_t length = sizeof(token);
    if (getsockopt(3, SOL_LOCAL, LOCAL_PEERTOKEN, &token, &length) || length != sizeof(token)) return 1;
    CFDataRef audit = CFDataCreate(NULL, (const UInt8 *)&token, sizeof(token));
    const void *key = kSecGuestAttributeAudit, *value = audit;
    CFDictionaryRef attributes = CFDictionaryCreate(NULL, &key, &value, 1,
        &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    SecCodeRef peer, self;
    if (SecCodeCopyGuestWithAttributes(NULL, attributes, kSecCSDefaultFlags, &peer) ||
        SecCodeCopySelf(kSecCSDefaultFlags, &self) ||
        SecCodeCheckValidity(peer, kSecCSDefaultFlags, NULL)) return 1;
    CFDataRef expected = code_hash(self), actual = code_hash(peer);
    if (!expected || !actual || !CFEqual(expected, actual)) return 1;
    pid_t pid = audit_token_to_pid(token);
    struct proc_bsdshortinfo child, parent;
    if (proc_pidinfo(pid, PROC_PIDT_SHORTBSDINFO, 0, &child, sizeof(child)) != sizeof(child)) return 1;
    pid_t ppid = (pid_t)child.pbsi_ppid;
    char path[PROC_PIDPATHINFO_MAXSIZE];
    long long uid = -1;
    if (proc_pidinfo(ppid, PROC_PIDT_SHORTBSDINFO, 0, &parent, sizeof(parent)) == sizeof(parent)) uid = parent.pbsi_uid;
    return peer_result(pid, ppid, proc_pidpath(ppid, path, sizeof(path)) > 0 ? path : NULL, getsid(pid), uid);
}
