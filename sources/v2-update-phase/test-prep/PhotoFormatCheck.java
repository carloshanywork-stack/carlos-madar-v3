import com.madar.rep.app.media.PhotoFormat;
import java.io.File;
import java.util.Objects;

public class PhotoFormatCheck {
    public static void main(String[] args) {
        String[] expected = {"image/jpeg", "image/webp", "image/webp", null, null};
        for (int i = 0; i < expected.length; i++) {
            String actual = PhotoFormat.mimeType(new File(args[i]));
            if (!Objects.equals(expected[i], actual)) throw new AssertionError("format " + i);
        }
        System.out.println("PASS JVM actual PhotoFormat: JPEG, WebP, mislabeled WebP, invalid, empty");
    }
}
