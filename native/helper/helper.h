#pragma once
#include <stdio.h>

/* Platform code connects to the local server and inspects an inherited connection on descriptor 3. */
int inspect_peer(void);
int connect_endpoint(const char *endpoint);
int exchange(int fd, int argc, char **argv, const char *route);
int peer_result(long pid, long parent, const char *path, long session, long long uid);
