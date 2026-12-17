package app.anikai.mobile;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;

// Both home and guest HTML are bundled. Never run remote HTML or scripts in this WebView.
final class WebSource {
    static final String HOME = "https://appassets.androidplatform.net/";
    static final String DIRECT = "https://direct.anikai.invalid/";
    private static final Pattern INVITE = Pattern.compile(
        "https://[a-z0-9][a-z0-9-]{2,62}\\.trycloudflare\\.com/#[A-Za-z0-9_-]{32}");
    static boolean validInvite(String link) {
        return link != null && INVITE.matcher(link).matches();
    }
    private static final Pattern DIRECT_OFFER = Pattern.compile("ANI1\\.[A-Za-z0-9_-]{80,65531}");
    private static final Pattern DIRECT_ANSWER = Pattern.compile("ANS1\\.[A-Za-z0-9_-]{80,65531}");
    static boolean validAnswer(String answer) {
        return answer != null && answer.length() <= 65536 && DIRECT_ANSWER.matcher(answer).matches();
    }
    static String sharedLink(String text) {
        if (text == null || text.length() > 65536) return "";
        // Only prefill a single invitation. The guest decides when to answer.
        String compact = text.replaceAll("\\s+","");
        if (DIRECT_OFFER.matcher(compact).matches()) return compact;
        if (text.length() > 4096) return "";
        for (String part : text.split("\\s+")) if (validInvite(part)) return part;
        return "";
    }

    private final AssetManager files;
    private final String origin;
    private final boolean room, direct;

    WebSource(AssetManager assets, String link) {
        files = assets;
        direct = DIRECT.equals(link);
        room = direct || validInvite(link);
        origin = direct ? DIRECT : room ? link.substring(0, link.indexOf('#')) : HOME;
    }

    private WebResourceResponse reply(int status, String mime, InputStream stream) {
        Map<String,String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("Referrer-Policy", "no-referrer");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Permissions-Policy","camera=(), microphone=(), geolocation=()");
        headers.put("Content-Security-Policy",
            "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; " +
            "img-src 'self'" + (room ? "" : " https://aniliberty.top") +
            "; media-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'");
        return new WebResourceResponse(mime, mime.startsWith("text/") || mime.contains("json") ? "UTF-8" : null,
            status, status==200 ? "OK" : "Unavailable", headers, stream);
    }
    private WebResourceResponse error(int status) {
        return reply(status, "text/plain", new ByteArrayInputStream(new byte[0]));
    }

    WebResourceResponse serve(WebResourceRequest request) {
        Uri uri = request.getUrl();
        String full = uri.toString();
        if (!room && "GET".equals(request.getMethod()) && !request.isForMainFrame()
                && full.matches("https://aniliberty\\.top/storage/[\\w/.-]+\\.(?:jpg|jpeg|png|webp|avif)")) return null;
        if (!full.startsWith(origin)) return error(403);
        if (room && !direct && !request.isForMainFrame() && full.equals(origin+"room") && "POST".equals(request.getMethod())) {
            return null; // Only the guest protocol goes to the HTTPS host.
        }
        if (!"GET".equals(request.getMethod())) return error(403);
        String name = uri.getEncodedPath();
        if (name == null || !name.startsWith("/")) return error(404);
        name = name.substring(1);
        try {
            if (room) {
                if (name.isEmpty()) name = direct ? "direct.html" : "guest.html";
                if (!name.matches("guest\\.css|playback\\.js|icon\\.svg") &&
                    !name.matches((direct ? "direct" : "guest")+"\\.(html|js)")) return error(404);
                name = "guest/" + name;
            } else {
                if (name.isEmpty()) name = "index.html";
                if (name.startsWith("api/") && !request.isForMainFrame()) return catalog(uri,name);
                if (!name.matches("index\\.html|app\\.css|(?:app|selection)\\.js|voices\\.mjs|icon\\.svg|art/[0-9]+(?:-banner)?\\.jpg|fonts/[a-z0-9-]+\\.woff2"))
                    return error(404);
            }
            String mime = name.endsWith(".html") ? "text/html" : (name.endsWith(".js")||name.endsWith(".mjs")) ? "text/javascript" :
                name.endsWith(".css") ? "text/css" : name.endsWith(".svg") ? "image/svg+xml" :
                name.endsWith(".woff2") ? "font/woff2" : "image/jpeg";
            return reply(200, mime, files.open(name));
        } catch (IOException | RuntimeException e) {
            return error(503);
        }
    }

    private WebResourceResponse catalog(Uri uri, String name) throws IOException {
        String path;
        String base="https://aniliberty.top/api/v1/anime/";
        if (name.equals("api/catalog")) {
            String page=uri.getQueryParameter("page"), query=uri.getQueryParameter("q");
            if (page == null || !page.matches("[1-9][0-9]{0,3}")) return error(400);
            path = "catalog/releases?limit=18&page="+page;
            if (query != null && query.length() > 0) {
                if (query.length()>140) return error(400);
                path += "&f%5Bsearch%5D=" + Uri.encode(query);
            }
        } else if (name.matches("api/releases/[1-9][0-9]{0,8}")) {
            path = name.substring(4);
        } else return error(404);

        HttpURLConnection conn=(HttpURLConnection)new URL(base+path).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setRequestProperty("User-Agent","ANIKAI Android/8.5.0");
        conn.setRequestProperty("Accept","application/json");
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(12000);
        try {
            if (conn.getResponseCode()!=200) return error(503);
            try(InputStream input=conn.getInputStream(); ByteArrayOutputStream bytes=new ByteArrayOutputStream()) {
                byte[] buf = new byte[16384];
                for(int n; (n=input.read(buf))!=-1;) {
                    if(bytes.size()+n>10*1024*1024) return error(413);
                    bytes.write(buf,0,n);
                }
                return reply(200,"application/json",new ByteArrayInputStream(bytes.toByteArray()));
            }
        } finally { conn.disconnect(); }
    }
}
