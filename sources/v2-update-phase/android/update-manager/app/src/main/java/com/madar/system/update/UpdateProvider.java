package com.madar.system.update;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.File;
import java.io.FileNotFoundException;

public final class UpdateProvider extends ContentProvider {
    @Override public boolean onCreate() { return true; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode) || getContext()==null) throw new FileNotFoundException("Invalid update URI");
        String base="content://"+getContext().getPackageName()+".updates/";
        String file=uri.toString().equals(base+"candidate")?"candidate.apk":
            uri.toString().equals(base+"rep")?"rep.apk":null;
        if (file==null) throw new FileNotFoundException("Invalid update URI");
        return ParcelFileDescriptor.open(new File(getContext().getCacheDir(),"updates/"+file),
            ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public String getType(Uri uri) { return "application/vnd.android.package-archive"; }
    @Override public Cursor query(Uri u,String[] p,String s,String[] a,String o) { return null; }
    @Override public Uri insert(Uri u,ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri u,String s,String[] a) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri u,ContentValues v,String s,String[] a) { throw new UnsupportedOperationException(); }
}
