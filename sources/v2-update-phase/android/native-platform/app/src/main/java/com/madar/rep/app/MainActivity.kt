package com.madar.rep.app

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.fragment.app.FragmentActivity
import com.madar.rep.app.ui.MadarRoot
import com.madar.rep.app.ui.theme.MadarTheme

class MainActivity : FragmentActivity() {
    private val container: AppContainer by lazy { (application as MadarApplication).container }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { MadarTheme { MadarRoot(container) } }
    }
}
