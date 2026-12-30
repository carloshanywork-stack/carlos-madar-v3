package com.madar.rep.app.media;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

public final class PhotoFormat {
    private PhotoFormat() {}

    public static String mimeType(File file) {
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] header = new byte[12];
            int length = 0;
            while (length < header.length) {
                int count = input.read(header, length, header.length - length);
                if (count < 0) break;
                length += count;
            }
            if (length >= 3 && (header[0] & 255) == 0xff &&
                (header[1] & 255) == 0xd8 && (header[2] & 255) == 0xff) return "image/jpeg";
            if (length == 12 && header[0] == 'R' && header[1] == 'I' &&
                header[2] == 'F' && header[3] == 'F' && header[8] == 'W' &&
                header[9] == 'E' && header[10] == 'B' && header[11] == 'P') return "image/webp";
        } catch (IOException error) {
            return null;
        }
        return null;
    }
}
