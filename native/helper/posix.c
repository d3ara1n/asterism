#define _POSIX_C_SOURCE 200809L
#include "helper.h"
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>

int connect_endpoint(const char *endpoint) {
    struct sockaddr_un addr = {0};
    if (!endpoint || strlen(endpoint) >= sizeof(addr.sun_path)) return -1;
    addr.sun_family = AF_UNIX;
    strcpy(addr.sun_path, endpoint);
    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    if (fd < 0 || connect(fd, (struct sockaddr *)&addr, sizeof(addr))) return -1;
    return fd;
}

int main(int argc, char **argv) {
    if (argc == 2 && !strcmp(argv[1], "--inspect-peer") && !getenv("ASTERISM_HELPER_ROUTE")) return inspect_peer();
    return exchange(connect_endpoint(getenv("ASTERISM_HELPER_SOCKET")), argc, argv, getenv("ASTERISM_HELPER_ROUTE"));
}
