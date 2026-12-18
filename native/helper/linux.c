#define _GNU_SOURCE
#include "helper.h"
#include <limits.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <unistd.h>

static FILE *status(pid_t pid) {
    char file[64];
    snprintf(file, sizeof(file), "/proc/%d/status", pid);
    return fopen(file, "r");
}

int inspect_peer(void) {
    struct ucred peer;
    socklen_t length = sizeof(peer);
    if (getsockopt(3, SOL_SOCKET, SO_PEERCRED, &peer, &length) || peer.uid != getuid()) return 1;
    char file[64], line[512], path[PATH_MAX];
    struct stat self, client;
    snprintf(file, sizeof(file), "/proc/%d/exe", peer.pid);
    if (stat("/proc/self/exe", &self) || stat(file, &client) ||
        self.st_dev != client.st_dev || self.st_ino != client.st_ino) return 1;
    FILE *info = status(peer.pid);
    if (!info) return 1;
    int parent = 0;
    while (fgets(line, sizeof(line), info)) if (sscanf(line, "PPid: %d", &parent) == 1) break;
    fclose(info);
    long long uid = -1;
    if ((info = status(parent))) {
        while (fgets(line, sizeof(line), info)) if (sscanf(line, "Uid: %*u %lld", &uid) == 1) break;
        fclose(info);
    }
    snprintf(file, sizeof(file), "/proc/%d/exe", parent);
    ssize_t n = readlink(file, path, sizeof(path));
    if (n > 0 && n < (ssize_t)sizeof(path)) path[n] = '\0'; else path[0] = '\0';
    return peer_result(peer.pid, parent, path[0] ? path : NULL, getsid(peer.pid), uid);
}
