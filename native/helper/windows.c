#define _CRT_SECURE_NO_WARNINGS
#define _WIN32_WINNT 0x0601
#define WIN32_LEAN_AND_MEAN
#include "helper.h"
#include <windows.h>
#include <tlhelp32.h>
#include <fcntl.h>
#include <io.h>
#include <stdlib.h>
#include <string.h>

static char *utf8(const wchar_t *text) {
    if (!text) return NULL;
    int size = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, text, -1, NULL, 0, NULL, NULL);
    char *bytes = size ? malloc(size) : NULL;
    if (!bytes || !WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, text, -1, bytes, size, NULL, NULL)) return NULL;
    return bytes;
}

static int image(DWORD pid, wchar_t *path) {
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!process) return 0;
    DWORD length = 32768;
    BOOL ok = QueryFullProcessImageNameW(process, 0, path, &length);
    CloseHandle(process);
    return ok;
}

int inspect_peer(void) {
    ULONG pid;
    if (!GetNamedPipeClientProcessId((HANDLE)_get_osfhandle(3), &pid)) return 1;
    wchar_t self[32768], path[32768];
    if (!image(GetCurrentProcessId(), self) || !image(pid, path) || _wcsicmp(self, path)) return 1;
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshot == INVALID_HANDLE_VALUE) return 1;
    PROCESSENTRY32W entry = {0};
    entry.dwSize = sizeof(entry);
    DWORD parent = 0;
    for (BOOL ok = Process32FirstW(snapshot, &entry); ok; ok = Process32NextW(snapshot, &entry)) {
        if (entry.th32ProcessID == pid) { parent = entry.th32ParentProcessID; break; }
    }
    CloseHandle(snapshot);
    return peer_result((long)pid, (long)parent, image(parent, path) ? utf8(path) : NULL, 0, -1);
}

int connect_endpoint(const char *endpoint) {
    if (!endpoint || strncmp(endpoint, "\\\\.\\pipe\\", 9)) return -1;
    HANDLE pipe = CreateFileA(endpoint, GENERIC_READ | GENERIC_WRITE, 0, NULL, OPEN_EXISTING,
        SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, NULL);
    if (pipe == INVALID_HANDLE_VALUE) return -1;
    return _open_osfhandle((intptr_t)pipe, _O_RDWR | _O_BINARY);
}

int wmain(int argc, wchar_t **wide) {
    _setmode(_fileno(stdout), _O_BINARY);
    if (argc == 2 && !wcscmp(wide[1], L"--inspect-peer") && !_wgetenv(L"ASTERISM_HELPER_ROUTE")) return inspect_peer();
    char **argv = calloc(argc, sizeof(*argv));
    if (!argv) return 1;
    for (int i = 1; i < argc; ++i) if (!(argv[i] = utf8(wide[i]))) return 1;
    return exchange(connect_endpoint(getenv("ASTERISM_HELPER_SOCKET")), argc, argv, utf8(_wgetenv(L"ASTERISM_HELPER_ROUTE")));
}
