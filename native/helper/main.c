#ifdef _WIN32
#define _CRT_SECURE_NO_WARNINGS
#include <io.h>
#define fdopen _fdopen
#else
#define _POSIX_C_SOURCE 200809L
#endif
#include "helper.h"
#include <stdlib.h>
#include <string.h>

/* Quote UTF-8 arguments without interpreting shell syntax or the opaque JSON route. */
static void quote(FILE *out, const char *value) {
    fputc('"', out);
    for (const unsigned char *p = (const unsigned char *)value; *p; ++p) {
        if (*p < 32) fprintf(out, "\\u%04x", (unsigned)*p);
        else {
            if (*p == '"' || *p == '\\') fputc('\\', out);
            fputc(*p, out);
        }
    }
    fputc('"', out);
}

int peer_result(long pid, long parent, const char *path, long session, long long uid) {
    printf("{\"pid\":%ld,\"parentPid\":%ld,\"parentExecutable\":", pid, parent);
    if (path) quote(stdout, path); else fputs("null", stdout);
    fputs(",\"sessionLeader\":", stdout);
    if (session > 0) printf("%ld", session); else fputs("null", stdout);
    fputs(",\"parentUid\":", stdout);
    if (uid >= 0) printf("%lld", uid); else fputs("null", stdout);
    return puts("}") < 0;
}

int exchange(int fd, int argc, char **argv, const char *route) {
    if (fd < 0 || !route || !*route) return 1;
    FILE *stream = fdopen(fd, "r+b");
    if (!stream) return 1;
    fprintf(stream, "{\"type\":\"helper\",\"route\":%s,\"args\":[", route);
    for (int i = 1; i < argc; ++i) {
        if (i > 1) fputc(',', stream);
        quote(stream, argv[i]);
    }
    fputs("]}\n", stream);
    if (fflush(stream) || ferror(stream) || fgetc(stream) != '+') return 1;
    char bytes[4096];
    size_t count;
    while ((count = fread(bytes, 1, sizeof(bytes), stream)) != 0) {
        if (fwrite(bytes, 1, count, stdout) != count) return 1;
    }
    return ferror(stream) || fflush(stdout) != 0;
}
