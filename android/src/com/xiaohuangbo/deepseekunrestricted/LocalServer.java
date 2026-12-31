package com.xiaohuangbo.deepseekunrestricted;

import android.content.Context;
import android.content.res.AssetManager;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.BindException;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;

/**
 * Serves the built web app from assets over http://127.0.0.1:18765.
 *
 * A real HTTP origin (rather than file://) gives localStorage, IndexedDB and
 * fetch a stable origin, and also matches the MCP backend's allowed origins.
 */
final class LocalServer implements Closeable {
    private final Context context;
    private final int port;
    private final ExecutorService pool = Executors.newCachedThreadPool(new ThreadFactory() {
        @Override
        public Thread newThread(Runnable runnable) {
            Thread thread = new Thread(runnable, "local-assets");
            thread.setDaemon(true);
            return thread;
        }
    });
    private volatile boolean running;
    /** 接管模式：端口由别的进程（上一个还没退干净的本应用）持有，这里只当作可用句柄 */
    private final boolean adopted;
    private ServerSocket serverSocket;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    /** 握手密钥文件名：放在应用私有 filesDir 下，只有本应用（同一 UID）读得到 */
    private static final String HANDSHAKE_FILE = "nanovm-handshake.key";
    /** 握手端点：回显 SHA-256(密钥 + 挑战)，用来证明端口上确实是本应用的服务 */
    private static final String HANDSHAKE_PATH = "/__nanovm/handshake";
    /** 进程内共享的握手密钥（obtain 时加载 / 生成）；拿不到就按「不是本应用」处理 */
    private static volatile String handshakeSecret;
    /** 进程内共享的服务实例：Activity 销毁不关闭它，返回手势退出后重进直接复用 */
    private static LocalServer shared;
    /** 本地代理的随机 token：只接受带它的请求，避免被别的页面当成开放代理；由宿主注入页面 JS 上下文，不写进 HTML */
    private final String proxyToken = Long.toHexString(SECURE_RANDOM.nextLong()) + Long.toHexString(SECURE_RANDOM.nextLong());

    String proxyToken() {
        return proxyToken;
    }

    private LocalServer(Context context, int port) {
        this(context, port, false);
    }

    private LocalServer(Context context, int port, boolean adopted) {
        this.context = context == null ? null : context.getApplicationContext();
        this.port = port;
        this.adopted = adopted;
        this.running = adopted;
    }

    /**
     * 取一个可用的本地服务：
     * 1. 本进程已有实例在监听 → 直接复用（修复返回手势退出后重进的 EADDRINUSE）；
     * 2. 绑定失败 → 短暂重试（上一个实例可能正在销毁）；
     * 3. 仍失败 → 用进程私有密钥握手，确认端口上就是本应用的旧服务 → 接管；
     * 4. 都不是 → 抛出原始异常，由界面提示端口被占用。
     */
    static synchronized LocalServer obtain(Context context, int port) throws IOException {
        LocalServer existing = shared;
        if (existing != null && existing.isAlive()) {
            return existing;
        }
        shared = null;
        handshakeSecret = loadOrCreateSecret(context);
        IOException last = null;
        for (int attempt = 0; attempt < 6; attempt += 1) {
            LocalServer server = new LocalServer(context, port);
            try {
                server.start();
                shared = server;
                return server;
            } catch (BindException bindError) {
                last = bindError;
                if (probeServesOurApp(port)) {
                    return new LocalServer(null, port, true);
                }
                try {
                    Thread.sleep(250);
                } catch (InterruptedException interruptError) {
                    Thread.currentThread().interrupt();
                    break;
                }
            } catch (IOException other) {
                last = other;
                break;
            }
        }
        if (last == null) {
            last = new IOException("bind failed");
        }
        throw last;
    }

    boolean isAlive() {
        if (!running) {
            return false;
        }
        if (adopted) {
            return probeServesOurApp(port);
        }
        ServerSocket socket = serverSocket;
        return socket != null && !socket.isClosed();
    }

    /** 端口上如果就是本应用（旧进程 / 未销毁实例）的服务，直接接管而不是报错 */
    private static boolean probeServesOurApp(int port) {
        String secret = handshakeSecret;
        if (secret == null || secret.isEmpty()) {
            // 密钥读不到 / 写不进：一律不接管（fail closed）
            return false;
        }
        byte[] raw = new byte[32];
        SECURE_RANDOM.nextBytes(raw);
        String challenge = toHex(raw);
        String expected = handshakeAnswer(secret, challenge);
        if (expected == null) {
            return false;
        }
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(
                "http://127.0.0.1:" + port + HANDSHAKE_PATH + "?challenge=" + challenge).openConnection();
            connection.setConnectTimeout(800);
            connection.setReadTimeout(800);
            connection.setRequestMethod("GET");
            // 不跟随重定向：占着端口的陌生进程不能把我们骗去请求别的主机
            connection.setInstanceFollowRedirects(false);
            if (connection.getResponseCode() != 200) {
                return false;
            }
            try (InputStream input = connection.getInputStream()) {
                byte[] head = new byte[256];
                int total = 0;
                int read;
                while (total < head.length && (read = input.read(head, total, head.length - total)) > 0) {
                    total += read;
                }
                String answer = new String(head, 0, total, StandardCharsets.UTF_8).trim();
                return constantTimeEquals(expected, answer);
            }
        } catch (Exception error) {
            return false;
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    /** 读取（没有就生成）进程私有握手密钥；写不进磁盘时返回 null，接管一律失败 */
    private static String loadOrCreateSecret(Context context) {
        if (context == null) {
            return handshakeSecret;
        }
        File file;
        try {
            file = new File(context.getFilesDir(), HANDSHAKE_FILE);
        } catch (Exception error) {
            return null;
        }
        try {
            if (file.exists()) {
                String value = readSmallText(file).trim();
                if (value.matches("[0-9a-f]{32,128}")) {
                    return value;
                }
            }
        } catch (Exception ignored) {
            // 读不到 / 内容不对：重新生成
        }
        byte[] raw = new byte[32];
        SECURE_RANDOM.nextBytes(raw);
        String value = toHex(raw);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(value.getBytes(StandardCharsets.UTF_8));
        } catch (Exception error) {
            return null;
        }
        return value;
    }

    private static String readSmallText(File file) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] chunk = new byte[512];
            int read;
            while (buffer.size() < 4096 && (read = input.read(chunk)) != -1) {
                buffer.write(chunk, 0, read);
            }
        }
        return new String(buffer.toByteArray(), StandardCharsets.UTF_8);
    }

    /** 握手应答：SHA-256(密钥 + ':' + 挑战)。密钥本身永远不出现在响应里。 */
    private static String handshakeAnswer(String secret, String challenge) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            digest.update(secret.getBytes(StandardCharsets.UTF_8));
            digest.update((byte) ':');
            digest.update(challenge.getBytes(StandardCharsets.UTF_8));
            return toHex(digest.digest());
        } catch (Exception error) {
            return null;
        }
    }

    private static String toHex(byte[] raw) {
        StringBuilder builder = new StringBuilder(raw.length * 2);
        for (byte value : raw) {
            builder.append(Character.forDigit((value >> 4) & 0xF, 16));
            builder.append(Character.forDigit(value & 0xF, 16));
        }
        return builder.toString();
    }

    private static boolean constantTimeEquals(String left, String right) {
        if (left == null || right == null) {
            return false;
        }
        byte[] a = left.getBytes(StandardCharsets.UTF_8);
        byte[] b = right.getBytes(StandardCharsets.UTF_8);
        if (a.length != b.length) {
            return false;
        }
        int diff = 0;
        for (int index = 0; index < a.length; index += 1) {
            diff |= a[index] ^ b[index];
        }
        return diff == 0;
    }

    void start() throws IOException {
        ServerSocket socket = new ServerSocket();
        socket.setReuseAddress(true);
        socket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port));
        serverSocket = socket;
        running = true;
        Thread accept = new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    try {
                        final Socket client = socket.accept();
                        pool.execute(new Runnable() {
                            @Override
                            public void run() {
                                handle(client);
                            }
                        });
                    } catch (IOException error) {
                        if (running) {
                            // Socket closed while shutting down; otherwise ignore one bad client.
                        }
                    }
                }
            }
        }, "local-assets-accept");
        accept.setDaemon(true);
        accept.start();
    }

    private void handle(Socket socket) {
        try (Socket client = socket) {
            client.setSoTimeout(15000);
            // 按字节读到头部结束（\r\n\r\n），后面的字节留给 body：
            // 用 BufferedReader 会预读，把 POST 的 body 吞进它自己的缓冲里。
            String headerText = readHeaderBlock(client.getInputStream(), 16384);
            if (headerText == null) {
                return;
            }
            String[] headerLines = headerText.split("\r\n");
            String requestLine = headerLines.length > 0 ? headerLines[0] : "";
            if (requestLine.isEmpty()) {
                return;
            }
            int contentLength = 0;
            String rangeHeader = null;
            for (int index = 1; index < headerLines.length; index += 1) {
                String line = headerLines[index];
                int colon = line.indexOf(':');
                if (colon > 0) {
                    String name = line.substring(0, colon).trim();
                    String value = line.substring(colon + 1).trim();
                    if ("content-length".equalsIgnoreCase(name)) {
                        try {
                            contentLength = Integer.parseInt(value);
                        } catch (NumberFormatException ignored) {
                            contentLength = 0;
                        }
                    } else if ("range".equalsIgnoreCase(name)) {
                        rangeHeader = value;
                    }
                }
            }

            String[] parts = requestLine.split(" ");
            String method = parts.length > 0 ? parts[0].toUpperCase(Locale.ROOT) : "GET";
            String target = parts.length > 1 ? parts[1] : "/";
            int qmark = target.indexOf('?');
            String rawQuery = qmark >= 0 ? target.substring(qmark + 1) : "";
            boolean proxyRoute = target.startsWith("/__nanovm/");
            if (!"GET".equals(method) && !"HEAD".equals(method) && !("POST".equals(method) && proxyRoute)) {
                sendText(client.getOutputStream(), 405, "Method Not Allowed", "Method Not Allowed");
                return;
            }

            // 代理请求可能带 body（curl -d / POST），其余路由只处理 GET/HEAD
            byte[] requestBody = new byte[0];
            if ("POST".equals(method) && contentLength > 0) {
                // 超过 4 MB 直接拒绝：原来会静默截断 body，让上传悄悄丢数据
                if (contentLength > 4 * 1024 * 1024) {
                    sendText(client.getOutputStream(), 413, "Payload Too Large",
                        "请求体超过代理上限 4 MB");
                    return;
                }
                requestBody = new byte[Math.min(contentLength, 4 * 1024 * 1024)];
                int offset = 0;
                while (offset < requestBody.length) {
                    int read = client.getInputStream().read(requestBody, offset, requestBody.length - offset);
                    if (read <= 0) {
                        break;
                    }
                    offset += read;
                }
            }

            String rawPath = target;
            int query = rawPath.indexOf('?');
            if (query >= 0) {
                rawPath = rawPath.substring(0, query);
            }
            String path;
            try {
                path = URLDecoder.decode(rawPath, "UTF-8");
            } catch (Exception error) {
                sendText(client.getOutputStream(), 400, "Bad Request", "Bad Request");
                return;
            }
            path = path.replace('\\', '/');
            if (path.equals("/__nanovm/ping") || path.equals("/__nanovm/fetch")) {
                serveProxy(client.getOutputStream(), path, rawQuery, method, requestBody);
                return;
            }
            if (path.equals(HANDSHAKE_PATH)) {
                serveHandshake(client.getOutputStream(), rawQuery, method);
                return;
            }
            if (path.contains("..") || path.indexOf('\0') >= 0) {
                sendText(client.getOutputStream(), 403, "Forbidden", "Forbidden");
                return;
            }
            if (!path.startsWith("/")) {
                path = "/" + path;
            }
            if (path.equals("/") || path.endsWith("/")) {
                path += "index.html";
            }

            AssetManager assets = context.getAssets();
            byte[] body = readAsset(assets, "public" + path);
            if (body == null && !hasExtension(path)) {
                body = readAsset(assets, "public/index.html");
            }
            if (body == null) {
                sendText(client.getOutputStream(), 404, "Not Found", "Not Found");
                return;
            }

            String contentType = contentType(path);
            if (contentType.startsWith("text/html") && body != null) {
                String html = new String(body, StandardCharsets.UTF_8);
                // 只注入非机密的 nanovm-app；代理 token 改由宿主在页面加载时注入 JS 上下文
                // （MainActivity.injectProxyToken），不再写进任何人都能读到的 HTML。
                String meta = "<meta name=\"nanovm-app\" content=\"android\">";
                if (html.contains("<head>")) {
                    html = html.replaceFirst("<head>", "<head>" + meta);
                } else {
                    html = meta + html;
                }
                body = html.getBytes(StandardCharsets.UTF_8);
            }
            int totalLength = body.length;
            int rangeStart = 0;
            int rangeEnd = body.length - 1;
            boolean partial = false;
            if (rangeHeader != null && rangeHeader.startsWith("bytes=") && body.length > 0) {
                String spec = rangeHeader.substring("bytes=".length()).trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    try {
                        String left = spec.substring(0, dash).trim();
                        String right = spec.substring(dash + 1).trim();
                        if (left.isEmpty()) {
                            int suffix = Integer.parseInt(right);
                            rangeStart = Math.max(0, body.length - suffix);
                            rangeEnd = body.length - 1;
                        } else {
                            rangeStart = Integer.parseInt(left);
                            rangeEnd = right.isEmpty() ? body.length - 1 : Integer.parseInt(right);
                        }
                        if (rangeStart < 0 || rangeEnd < rangeStart || rangeStart >= body.length) {
                            OutputStream invalid = client.getOutputStream();
                            invalid.write(("HTTP/1.1 416 Range Not Satisfiable\r\n"
                                + "Content-Range: bytes */" + body.length + "\r\n"
                                + "Content-Length: 0\r\n"
                                + "Connection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
                            invalid.flush();
                            return;
                        }
                        rangeEnd = Math.min(rangeEnd, body.length - 1);
                        body = Arrays.copyOfRange(body, rangeStart, rangeEnd + 1);
                        partial = true;
                    } catch (NumberFormatException ignored) {
                        // A malformed Range falls back to the full body.
                    }
                }
            }

            OutputStream output = client.getOutputStream();
            String status = partial ? "206 Partial Content" : "200 OK";
            String header = "HTTP/1.1 " + status + "\r\n"
                + "Content-Type: " + contentType + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Accept-Ranges: bytes\r\n"
                + (partial ? ("Content-Range: bytes " + rangeStart + "-" + rangeEnd + "/"
                    + totalLength + "\r\n") : "")
                + "Cache-Control: no-cache\r\n"
                + "X-Content-Type-Options: nosniff\r\n"
                + "Connection: close\r\n\r\n";
            output.write(header.getBytes(StandardCharsets.ISO_8859_1));
            if (!"HEAD".equals(method)) {
                output.write(body);
            }
            output.flush();
        } catch (Exception ignored) {
            // A broken asset request must not take down the accept loop.
        }
    }

    private static byte[] readAsset(AssetManager assets, String name) {
        try (InputStream input = assets.open(name)) {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
            }
            return output.toByteArray();
        } catch (FileNotFoundException error) {
            return null;
        } catch (IOException error) {
            return null;
        }
    }

    private static boolean hasExtension(String path) {
        String name = path.substring(path.lastIndexOf('/') + 1);
        return name.indexOf('.') > 0;
    }

    private static String contentType(String path) {
        int dot = path.lastIndexOf('.');
        String ext = dot >= 0 ? path.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        switch (ext) {
            case "html":
            case "htm":
                return "text/html; charset=utf-8";
            case "js":
            case "mjs":
                return "application/javascript; charset=utf-8";
            case "css":
                return "text/css; charset=utf-8";
            case "json":
            case "map":
                return "application/json; charset=utf-8";
            case "txt":
                return "text/plain; charset=utf-8";
            case "svg":
                return "image/svg+xml";
            case "png":
                return "image/png";
            case "jpg":
            case "jpeg":
                return "image/jpeg";
            case "gif":
                return "image/gif";
            case "webp":
                return "image/webp";
            case "ico":
                return "image/x-icon";
            case "woff2":
                return "font/woff2";
            case "woff":
                return "font/woff";
            case "ttf":
                return "font/ttf";
            case "wasm":
                return "application/wasm";
            default:
                return "application/octet-stream";
        }
    }

    /**
     * 打开上游连接：最多跟随 5 次重定向，每一跳都校验协议与主机，避免跳到私网。
     */
    private HttpURLConnection connectUpstream(
        URL start,
        String method,
        String bodyText,
        String requestContentType
    ) throws IOException {
        URL current = start;
        HttpURLConnection connection = null;
        for (int hop = 0; hop < 5; hop++) {
            String proto = current.getProtocol() == null ? "" : current.getProtocol().toLowerCase(Locale.ROOT);
            if (!"http".equals(proto) && !"https".equals(proto)) {
                throw new IOException("unsupported protocol");
            }
            if (isBlockedHost(current.getHost())) {
                throw new IOException("forbidden host target (SSRF blocked)");
            }
            if (connection != null) {
                connection.disconnect();
            }
            connection = (HttpURLConnection) current.openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(20000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("User-Agent", "Mozilla/5.0 (NanoVM Slim)");
            connection.setRequestProperty("Accept", "*/*");
            connection.setRequestMethod(method);
            if (hop == 0 && bodyText != null && !"GET".equals(method) && !"HEAD".equals(method)) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", requestContentType);
                OutputStream requestStream = connection.getOutputStream();
                requestStream.write(bodyText.getBytes(StandardCharsets.UTF_8));
                requestStream.flush();
                requestStream.close();
            }
            int status = connection.getResponseCode();
            if (status >= 300 && status < 400) {
                String location = connection.getHeaderField("Location");
                if (location == null || location.isEmpty()) {
                    return connection;
                }
                current = new URL(current, location);
                continue;
            }
            return connection;
        }
        if (connection != null) {
            connection.disconnect();
        }
        throw new IOException("too many redirects");
    }

    /** 握手端点：只有知道进程私有密钥的一方能算出应答，密钥本身不回显。 */
    private void serveHandshake(OutputStream output, String rawQuery, String method)
        throws IOException {
        if (!"GET".equals(method)) {
            sendText(output, 405, "Method Not Allowed", "Method Not Allowed");
            return;
        }
        String secret = handshakeSecret;
        String challenge = queryParam(rawQuery, "challenge");
        if (secret == null || secret.isEmpty() || challenge == null
            || !challenge.matches("[0-9a-fA-F]{1,128}")) {
            sendText(output, 404, "Not Found", "Not Found");
            return;
        }
        String answer = handshakeAnswer(secret, challenge.toLowerCase(Locale.ROOT));
        if (answer == null) {
            sendText(output, 500, "Internal Server Error", "handshake unavailable");
            return;
        }
        sendText(output, 200, "OK", answer);
    }

    /**
     * 本地反向代理：页面同源访问它，它用 HttpURLConnection 真发请求。
     * 这样 APK 里的 NanoVM 就能访问任意站点，不受 WebView 的 CORS 限制。
     */
    private void serveProxy(
        OutputStream output,
        String path,
        String rawQuery,
        String requestMethod,
        byte[] requestBody
    ) throws IOException {
        String token = queryParam(rawQuery, "token");
        if (token == null || !token.equals(proxyToken)) {
            sendText(output, 403, "Forbidden", "bad token");
            return;
        }
        if ("/__nanovm/ping".equals(path)) {
            sendText(output, 200, "OK", "ok");
            return;
        }
        String targetUrl = queryParam(rawQuery, "url");
        if (targetUrl == null || targetUrl.isEmpty()) {
            sendText(output, 400, "Bad Request", "missing url");
            return;
        }

        URL url;
        try {
            url = new URL(targetUrl);
            String proto = url.getProtocol().toLowerCase(Locale.ROOT);
            if (!"http".equals(proto) && !"https".equals(proto)) {
                sendText(output, 400, "Bad Request", "unsupported protocol");
                return;
            }
            if (isBlockedHost(url.getHost())) {
                sendText(output, 403, "Forbidden", "forbidden host target (SSRF blocked)");
                return;
            }
        } catch (Exception error) {
            sendText(output, 400, "Bad Request", "invalid url");
            return;
        }

        String upstreamMethod = queryParam(rawQuery, "method");
        if (upstreamMethod == null || upstreamMethod.isEmpty()) {
            upstreamMethod = "GET";
        }
        upstreamMethod = upstreamMethod.toUpperCase(Locale.ROOT);
        String bodyText = requestBody.length > 0
            ? new String(requestBody, StandardCharsets.UTF_8)
            : null;
        String requestContentType = queryParam(rawQuery, "ctype");
        if (requestContentType == null || requestContentType.isEmpty()) {
            requestContentType = "application/x-www-form-urlencoded";
        }

        HttpURLConnection connection = null;
        try {
            connection = connectUpstream(url, upstreamMethod, bodyText, requestContentType);
            int status = connection.getResponseCode();
            InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            byte[] payload = readLimited(input, 8 * 1024 * 1024);
            String type = connection.getContentType();
            if (type == null || type.isEmpty()) {
                type = "application/octet-stream";
            }
            StringBuilder headerBuilder = new StringBuilder();
            // The frontend reads the bytes and X-NanoVM-Type. Never serve remote
            // payloads as executable documents on the application's origin.
            headerBuilder.append("HTTP/1.1 200 OK\r\n")
                .append("Content-Type: application/octet-stream\r\n")
                .append("Content-Security-Policy: sandbox; default-src 'none'\r\n")
                .append("X-Content-Type-Options: nosniff\r\n")
                .append("Content-Length: ").append(payload.length).append("\r\n")
                .append("Cache-Control: no-store\r\n")
                .append("X-NanoVM-Status: ").append(status).append("\r\n")
                .append("X-NanoVM-Type: ").append(type).append("\r\n");
            // 把上游响应头转发给页面（curl -I 要用），跳过会破坏本地响应的几个
            for (java.util.Map.Entry<String, java.util.List<String>> entry
                : connection.getHeaderFields().entrySet()) {
                String name = entry.getKey();
                if (name == null || name.isEmpty()) {
                    continue;
                }
                String lower = name.toLowerCase(Locale.ROOT);
                if ("content-length".equals(lower) || "transfer-encoding".equals(lower)
                    || "connection".equals(lower) || "content-encoding".equals(lower)
                    || lower.startsWith("x-nanovm-")) {
                    continue;
                }
                java.util.List<String> values = entry.getValue();
                if (values == null || values.isEmpty()) {
                    continue;
                }
                headerBuilder.append("X-NanoVM-H-").append(name)
                    .append(": ").append(values.get(0).replace("\r", " ").replace("\n", " "))
                    .append("\r\n");
            }
            headerBuilder.append("Connection: close\r\n\r\n");
            String header = headerBuilder.toString();
            output.write(header.getBytes(StandardCharsets.ISO_8859_1));
            if (!"HEAD".equals(requestMethod) && !"HEAD".equals(upstreamMethod)) {
                output.write(payload);
            }
            output.flush();
        } catch (Exception error) {
            String message = error.getClass().getSimpleName() + ": " + String.valueOf(error.getMessage());
            sendText(output, 502, "Bad Gateway", message);
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    private static boolean isBlockedHost(String host) {
        if (host == null || host.isEmpty()) {
            return true;
        }
        String lower = host.toLowerCase(Locale.ROOT);
        if (lower.equals("localhost") || lower.endsWith(".localhost") || lower.endsWith(".local") || lower.endsWith(".internal")) {
            return true;
        }
        try {
            InetAddress[] addresses = InetAddress.getAllByName(host);
            for (InetAddress addr : addresses) {
                if (addr.isLoopbackAddress() || addr.isAnyLocalAddress() || addr.isLinkLocalAddress() || addr.isSiteLocalAddress()) {
                    return true;
                }
                byte[] raw = addr.getAddress();
                if (raw.length == 4) {
                    int b0 = raw[0] & 0xFF;
                    int b1 = raw[1] & 0xFF;
                    // 100.64.0.0/10 CGNAT
                    if (b0 == 100 && (b1 >= 64 && b1 <= 127)) {
                        return true;
                    }
                    // 169.254.0.0/16 Link-local / metadata
                    if (b0 == 169 && b1 == 254) {
                        return true;
                    }
                    // 0.0.0.0/8
                    if (b0 == 0) {
                        return true;
                    }
                }
            }
        } catch (Exception e) {
            return true;
        }
        return false;
    }

    private static String queryParam(String rawQuery, String name) {
        if (rawQuery == null || rawQuery.isEmpty()) {
            return null;
        }
        for (String pair : rawQuery.split("&")) {
            int equals = pair.indexOf('=');
            String key = equals >= 0 ? pair.substring(0, equals) : pair;
            if (!name.equals(key)) {
                continue;
            }
            String value = equals >= 0 ? pair.substring(equals + 1) : "";
            try {
                return URLDecoder.decode(value, "UTF-8");
            } catch (Exception error) {
                return value;
            }
        }
        return null;
    }

    private static byte[] readLimited(InputStream input, int limit) throws IOException {
        if (input == null) {
            return new byte[0];
        }
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        int total = 0;
        int read;
        try {
            while (total < limit && (read = input.read(chunk)) != -1) {
                int allowed = Math.min(read, limit - total);
                buffer.write(chunk, 0, allowed);
                total += allowed;
                // 单个分片就已超过上限：继续读会静默截断，让 curl 写出短文件却报成功，
                // 所以这里显式失败，交给上层转成 502。
                if (read > allowed) {
                    throw new IOException("响应超过代理上限 " + (limit / (1024 * 1024)) + " MB");
                }
            }
            // 刚好读满上限后再探一字节：仍有数据即截断
            if (total >= limit && input.read() != -1) {
                throw new IOException("响应超过代理上限 " + (limit / (1024 * 1024)) + " MB");
            }
        } finally {
            input.close();
        }
        return buffer.toByteArray();
    }

    /** 读到第一个空行为止，返回头部原文（不含结尾的空行）；超长或直接 EOF 返回 null */
    private static String readHeaderBlock(InputStream input, int limit) throws IOException {
        java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream();
        int matched = 0;
        int read;
        while ((read = input.read()) != -1) {
            buffer.write(read);
            if ((matched == 0 || matched == 2) && read == '\r') {
                matched += 1;
            } else if ((matched == 1 || matched == 3) && read == '\n') {
                matched += 1;
            } else {
                matched = 0;
            }
            if (matched == 4) {
                break;
            }
            if (buffer.size() > limit) {
                return null;
            }
        }
        String text = new String(buffer.toByteArray(), StandardCharsets.ISO_8859_1);
        int end = text.lastIndexOf("\r\n\r\n");
        if (end >= 0) {
            text = text.substring(0, end);
        }
        return text;
    }

    private static void sendText(OutputStream output, int status, String reason, String text)
        throws IOException {
        byte[] body = text.getBytes(StandardCharsets.UTF_8);
        String header = "HTTP/1.1 " + status + " " + reason + "\r\n"
            + "Content-Type: text/plain; charset=utf-8\r\n"
            + "Content-Length: " + body.length + "\r\n"
            + "Connection: close\r\n\r\n";
        output.write(header.getBytes(StandardCharsets.ISO_8859_1));
        output.write(body);
        output.flush();
    }

    @Override
    public void close() {
        synchronized (LocalServer.class) {
            if (shared == this) {
                shared = null;
            }
        }
        running = false;
        if (adopted) {
            // 端口属于旧实例，不归我们关
            return;
        }
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
            }
        }
        pool.shutdownNow();
    }
}
